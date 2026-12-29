import "server-only";
import { randomUUID } from "node:crypto";
import { and, asc, desc, eq, isNotNull, isNull, lt, ne, sql } from "drizzle-orm";
import { db, schema } from "@/db";
import { creditPlan, type CreditTerms } from "@/lib/credit";
import { todayISO } from "@/lib/format";
import { can, type Access } from "@/lib/permissions";
import type { PAYMENT_METHODS } from "@/lib/sales";
import { getCashSummary, lockOpenRegister } from "./cash";
import { fromPage, type Page } from "./paging";
import type { Tx } from "./stock";

/**
 * Crediário: cada parcela é uma conta a receber ligada à venda (finance_entries.sale_id). Ordem das travas em
 * tudo o que mexe em dinheiro: primeiro o caixa aberto, depois a venda ou a parcela.
 */

const f = schema.financeEntries;
const c = schema.customers;
const s = schema.sales;

type Method = (typeof PAYMENT_METHODS)[number]["value"];
type Actor = Access & { companyId: string; userId: string };
export type CreditResult = { ok: true; message: string } | { ok: false; message: string };

/** Outra tela ou pessoa mexeu na parcela: agir agora valeria para um recebimento diferente do que foi mostrado. */
const STALE = "Esta parcela mudou depois que esta tela foi aberta. Atualize a página e confira antes de continuar.";

export async function insertInstallments(
  tx: Tx,
  input: { companyId: string; userId: string; saleId: string; saleNumber: number; customerId: string; amountCents: number; credit: CreditTerms },
) {
  const plan = creditPlan(input.amountCents, input.credit);
  const groupId = randomUUID();
  await tx.insert(f).values(
    plan.map((p) => ({
      companyId: input.companyId,
      type: "receber" as const,
      description: `Crediário da venda nº ${input.saleNumber}`,
      category: "Crediário",
      customerId: input.customerId,
      amountCents: p.amountCents,
      dueDate: p.dueDate,
      groupId,
      saleId: input.saleId,
      installment: p.installment,
      installments: plan.length,
      createdBy: input.userId,
    })),
  );
}

/** Venda cancelada: apaga as parcelas. Falso (sem apagar nada) se alguma já foi recebida. */
export async function removeInstallments(tx: Tx, companyId: string, saleId: string): Promise<boolean> {
  const rows = await tx
    .select({ paidDate: f.paidDate })
    .from(f)
    .where(and(eq(f.companyId, companyId), eq(f.saleId, saleId)))
    .orderBy(asc(f.id))
    .for("update");
  if (rows.some((r) => r.paidDate)) return false;
  if (rows.length) await tx.delete(f).where(and(eq(f.companyId, companyId), eq(f.saleId, saleId)));
  return true;
}

/**
 * Recebe uma parcela hoje. Valor maior que o da parcela entra como juros; menor, ou deixa o restante em aberto
 * (a parcela é dividida em duas linhas) ou encerra com desconto. Em dinheiro exige caixa aberto.
 */
export async function receiveInstallment(
  who: Actor,
  input: { id: string; revision: number; amountCents: number; method: Method; rest: "aberto" | "desconto" },
): Promise<CreditResult> {
  return db.transaction(async (tx) => {
    const nothing = input.amountCents === 0;
    const register = await lockOpenRegister(tx, who.companyId);
    if (!register && !nothing && input.method === "dinheiro") return { ok: false, message: "Abra o caixa para receber em dinheiro." };
    const [entry] = await tx
      .select()
      .from(f)
      .where(and(eq(f.companyId, who.companyId), eq(f.id, input.id), isNotNull(f.saleId)))
      .for("update");
    if (!entry) return { ok: false, message: "Parcela não encontrada." };
    if (entry.paidDate) return { ok: false, message: "Esta parcela já foi recebida. Atualize a página para ver." };
    if (entry.revision !== input.revision) return { ok: false, message: STALE };
    if (nothing && input.rest === "aberto") return { ok: false, message: "Informe o valor recebido." };
    if (nothing && !can(who, "cancelar_vendas")) {
      return { ok: false, message: "Só quem pode cancelar vendas encerra uma parcela sem receber nada." };
    }

    const missing = entry.amountCents - input.amountCents;
    const split = missing > 0 && input.rest === "aberto";
    await tx
      .update(f)
      .set({
        amountCents: split ? input.amountCents : entry.amountCents,
        paidDate: todayISO(),
        paidAmountCents: input.amountCents,
        paymentMethod: nothing ? null : input.method,
        cashRegisterId: nothing ? null : (register?.id ?? null),
        receivedBy: who.userId,
        revision: entry.revision + 1,
      })
      .where(eq(f.id, entry.id));
    if (split) {
      await tx.insert(f).values({
        companyId: entry.companyId,
        type: entry.type,
        description: entry.description,
        category: entry.category,
        customerId: entry.customerId,
        amountCents: missing,
        dueDate: entry.dueDate,
        groupId: entry.groupId,
        saleId: entry.saleId,
        installment: entry.installment,
        installments: entry.installments,
        createdBy: who.userId,
      });
      return { ok: true, message: "Recebimento registrado. O restante da parcela continua em aberto." };
    }
    return { ok: true, message: nothing ? "Parcela encerrada sem recebimento." : "Recebimento registrado." };
  });
}

/**
 * Desfaz um recebimento lançado errado. Quem recebeu desfaz o próprio com o caixa ainda aberto (ou no mesmo dia,
 * se não havia caixa); `conferir_caixa` desfaz os outros. Dinheiro de caixa já fechado não volta: a gaveta daquele dia já foi conferida.
 */
export async function undoReceipt(who: Actor, { id, revision }: { id: string; revision: number }): Promise<CreditResult> {
  return db.transaction(async (tx) => {
    const register = await lockOpenRegister(tx, who.companyId);
    const [entry] = await tx
      .select()
      .from(f)
      .where(and(eq(f.companyId, who.companyId), eq(f.id, id), isNotNull(f.saleId)))
      .for("update");
    if (!entry) return { ok: false, message: "Parcela não encontrada." };
    if (!entry.paidDate) return { ok: false, message: "Este recebimento já foi desfeito. Atualize a página para ver." };
    if (entry.revision !== revision) return { ok: false, message: STALE };
    const manager = can(who, "conferir_caixa");
    if (!manager && entry.receivedBy !== who.userId) {
      return { ok: false, message: "Só quem recebeu ou quem pode corrigir o caixa dos outros desfaz." };
    }
    const cash = entry.paymentMethod === "dinheiro";
    if (entry.cashRegisterId && entry.cashRegisterId !== register?.id) {
      if (cash) return { ok: false, message: "O caixa que recebeu este dinheiro já foi fechado e conferido; não dá para desfazer." };
      if (!manager) return { ok: false, message: "O caixa deste recebimento já foi fechado. Peça a quem confere o caixa." };
    }
    if (!entry.cashRegisterId && !manager && entry.paidDate !== todayISO()) {
      return { ok: false, message: "Este recebimento é de outro dia. Peça a quem confere o caixa para desfazer." };
    }
    if (cash && register) {
      const { expectedCashCents } = await getCashSummary(who.companyId, register.id, tx);
      if (expectedCashCents < (entry.paidAmountCents ?? 0)) {
        return { ok: false, message: "Não há dinheiro suficiente na gaveta para devolver. Desfaça a sangria ou registre um suprimento antes." };
      }
    }
    // Recebimento parcial: o restante que ficou em outra linha volta para esta.
    const rest = await tx
      .delete(f)
      .where(
        and(
          eq(f.companyId, who.companyId),
          eq(f.saleId, entry.saleId!),
          eq(f.installment, entry.installment),
          isNull(f.paidDate),
          ne(f.id, entry.id),
        ),
      )
      .returning({ amountCents: f.amountCents });
    await tx
      .update(f)
      .set({
        amountCents: rest.reduce((sum, r) => sum + r.amountCents, entry.amountCents),
        paidDate: null,
        paidAmountCents: null,
        paymentMethod: null,
        cashRegisterId: null,
        receivedBy: null,
        revision: entry.revision + 1,
      })
      .where(eq(f.id, entry.id));
    return { ok: true, message: "Recebimento desfeito. A parcela voltou a ficar em aberto." };
  });
}

export type CreditFilter = { situation: "abertas" | "atrasadas" | "recebidas"; q?: string; customerId?: string };

function creditWhere(companyId: string, filter: CreditFilter) {
  const term = filter.q?.trim();
  return and(
    eq(f.companyId, companyId),
    isNotNull(f.saleId),
    filter.situation === "recebidas" ? isNotNull(f.paidDate) : isNull(f.paidDate),
    filter.situation === "atrasadas" ? lt(f.dueDate, todayISO()) : undefined,
    filter.customerId ? eq(f.customerId, filter.customerId) : undefined,
    term ? sql`(${c.name} ilike ${`%${term}%`} or ${s.number}::text = ${term.replace(/^#/, "")})` : undefined,
  );
}

export async function listInstallments(companyId: string, filter: CreditFilter, page: Page) {
  const query = db
    .select({ entry: f, customerName: c.name, saleNumber: s.number, receivedByName: schema.users.name })
    .from(f)
    .innerJoin(s, eq(s.id, f.saleId))
    .leftJoin(c, eq(c.id, f.customerId))
    .leftJoin(schema.users, eq(schema.users.id, f.receivedBy))
    .where(creditWhere(companyId, filter))
    .orderBy(
      ...(filter.situation === "recebidas" ? [desc(f.paidDate), desc(f.updatedAt)] : [asc(f.dueDate), asc(c.name)]),
      asc(f.installment),
      asc(f.id),
    )
    .$dynamic();
  return fromPage(query, page);
}

/** Quantidade e soma do filtro inteiro, não só da página mostrada. */
export async function installmentsTotals(companyId: string, filter: CreditFilter) {
  const [row] = await db
    .select({
      count: sql<number>`count(*)::int`,
      total: sql<string>`coalesce(sum(case when ${f.paidDate} is not null then coalesce(${f.paidAmountCents}, 0) else ${f.amountCents} end), 0)::bigint`,
    })
    .from(f)
    .innerJoin(s, eq(s.id, f.saleId))
    .leftJoin(c, eq(c.id, f.customerId))
    .where(creditWhere(companyId, filter));
  return { count: row.count, totalCents: Number(row.total) };
}

/** Em aberto e em atraso no crediário: de um cliente ou da empresa inteira. */
export async function creditSummary(companyId: string, customerId?: string) {
  const today = todayISO();
  const [row] = await db
    .select({
      open: sql<string>`coalesce(sum(${f.amountCents}), 0)::bigint`,
      overdue: sql<string>`coalesce(sum(${f.amountCents}) filter (where ${f.dueDate} < ${today}), 0)::bigint`,
      overdueCustomers: sql<number>`(count(distinct ${f.customerId}) filter (where ${f.dueDate} < ${today}))::int`,
      next7: sql<string>`coalesce(sum(${f.amountCents}) filter (where ${f.dueDate} between ${today}::date and ${today}::date + 7), 0)::bigint`,
    })
    .from(f)
    .where(and(eq(f.companyId, companyId), isNotNull(f.saleId), isNull(f.paidDate), customerId ? eq(f.customerId, customerId) : undefined));
  return { openCents: Number(row.open), overdueCents: Number(row.overdue), overdueCustomers: row.overdueCustomers, next7Cents: Number(row.next7) };
}
