import "server-only";
import { createHash } from "node:crypto";
import { saleCommissions } from "@/lib/commission";
import { and, desc, eq, gte, inArray, lt, sql, type SQL } from "drizzle-orm";
import { db, schema } from "@/db";
import { fromPage, type Page } from "./paging";
import { can, canOpenSales, type Access } from "@/lib/permissions";
import type { SessionPayload } from "@/lib/session";
import { applyStockMove, lockProducts, type Tx } from "./stock";
import { getCashSummary } from "./cash";
import { AgendaError, linkAppointmentToSale, unlinkSaleFromAppointment } from "./agenda";
import { validateCredit } from "@/lib/credit";
import { insertInstallments, removeInstallments } from "./credit";
import { creditAmount, lineTotalCents, validateSale, type SaleInput, saleInputSchema } from "@/lib/sales";

/** Erro de regra de negócio: a mensagem pode ser mostrada ao usuário. */
export class SaleError extends Error {}

export type CurrentPrice = { kind: "product" | "service"; id: string; name: string; priceCents: number };

/** O cadastro mudou depois que o item foi para o carrinho: nada foi gravado, e quem vende precisa confirmar. */
export class PriceChangedError extends SaleError {
  constructor(readonly prices: CurrentPrice[]) {
    super("O preço mudou no cadastro.");
  }
}

const s = schema.sales;

/** `allowCredit`: a pessoa pode vender no crediário e a empresa usa o módulo. Conferido só ao gravar venda nova. */
export type SaleOptions = { allowCredit?: boolean };

/**
 * Registra a venda numa única transação: confere o caixa aberto, busca preços no
 * cadastro (nunca confia no navegador), grava itens e pagamentos e baixa o estoque.
 * Estoque pode ficar negativo: a venda não é bloqueada, o PDV só avisa.
 */
export async function createSale(session: SessionPayload, raw: SaleInput, options: SaleOptions = {}) {
  try {
    return await createSaleTx(session, raw, options);
  } catch (err) {
    // Duas tentativas com a mesma chave sem caixa travado: a segunda esbarra no índice e relê a primeira.
    if (isRequestConflict(err)) return createSaleTx(session, raw, options);
    if (err instanceof AgendaError) throw new SaleError(err.message);
    throw err;
  }
}

/** Resumo do conteúdo do pedido (sem a chave): itens, preços vistos, cliente, pagamento, desconto e observação. */
function requestHash(input: ReturnType<typeof saleInputSchema.parse>) {
  const { requestId: _key, credit, ...content } = input;
  void _key;
  // Sem crediário o resumo é o mesmo de antes de ele existir: repetição que atravessa a atualização continua valendo.
  return createHash("sha256").update(JSON.stringify(credit ? { ...content, credit } : content)).digest("hex");
}

/**
 * Situação de uma tentativa do PDV: a venda que ela gravou (inclusive cancelada) ou null. Usado para
 * conferir uma tentativa sem resposta depois de recarregar a página.
 */
/** A tentativa já foi descartada: o pedido original, se chegar agora, não grava nada. */
export class DiscardedRequestError extends SaleError {
  constructor() {
    super("Esta tentativa de venda foi conferida e descartada no PDV. Nada foi gravado. Se for o caso, faça a venda de novo.");
  }
}

/** Trava a chave de repetição até o fim da transação: a venda e o descarte da mesma chave nunca correm juntos. */
async function lockRequest(tx: Tx, companyId: string, requestId: string) {
  await tx.execute(sql`select pg_advisory_xact_lock(hashtextextended(${`venda:${companyId}:${requestId}`}, 0))`);
}

export type RequestResolution =
  | { state: "registrada"; id: string; number: number; canceled: boolean; totalCents: number; changeCents: number }
  | { state: "descartada" }
  | { state: "alheia" };

/**
 * Desfecho definitivo de uma tentativa sem resposta: ou a venda dela já está gravada, ou a chave fica
 * descartada de vez (o pedido original, se ainda estiver a caminho, é recusado). Sob a mesma trava que a
 * venda usa, então não existe "não achei agora, mas grava daqui a pouco".
 */
export async function resolveSaleRequest(session: SessionPayload, requestId: string): Promise<RequestResolution> {
  return db.transaction(async (tx) => {
    await lockRequest(tx, session.companyId, requestId);
    const [row] = await tx
      .select({ id: s.id, number: s.number, status: s.status, totalCents: s.totalCents, changeCents: s.changeCents, userId: s.userId })
      .from(s)
      .where(and(eq(s.companyId, session.companyId), eq(s.requestId, requestId)))
      .limit(1);
    if (row) {
      // Chave de outra pessoa: não mostra a venda dela nem descarta nada.
      if (row.userId !== session.userId) return { state: "alheia" };
      return { state: "registrada", id: row.id, number: row.number, canceled: row.status === "canceled", totalCents: row.totalCents, changeCents: row.changeCents };
    }
    await tx
      .insert(schema.discardedSaleRequests)
      .values({ companyId: session.companyId, requestId, userId: session.userId })
      .onConflictDoNothing();
    return { state: "descartada" };
  });
}

function isRequestConflict(err: unknown) {
  const e = (err as { cause?: unknown })?.cause ?? err;
  const pg = e as { code?: string; constraint_name?: string; constraint?: string };
  return pg?.code === "23505" && (pg.constraint_name ?? pg.constraint) === "sales_company_request_uq";
}

async function createSaleTx(session: SessionPayload, raw: SaleInput, { allowCredit = false }: SaleOptions) {
  const parsed = saleInputSchema.safeParse(raw);
  if (!parsed.success) throw new SaleError(parsed.error.issues[0]?.message ?? "Dados inválidos");
  const input = parsed.data;
  const companyId = session.companyId;

  return db.transaction(async (tx) => {
    // Trava o caixa aberto: serializa as vendas da empresa (numeração e baixa de estoque).
    // A repetição é conferida depois da trava, para duas tentativas simultâneas não passarem juntas.
    const [register] = await tx
      .select({ id: schema.cashRegisters.id })
      .from(schema.cashRegisters)
      .where(and(eq(schema.cashRegisters.companyId, companyId), eq(schema.cashRegisters.status, "open")))
      .for("update");
    const hash = input.requestId ? requestHash(input) : null;
    if (input.requestId) {
      await lockRequest(tx, companyId, input.requestId);
      const [discarded] = await tx
        .select({ id: schema.discardedSaleRequests.requestId })
        .from(schema.discardedSaleRequests)
        .where(and(eq(schema.discardedSaleRequests.companyId, companyId), eq(schema.discardedSaleRequests.requestId, input.requestId)))
        .limit(1);
      if (discarded) throw new DiscardedRequestError();
      // Mesma tentativa de novo (a resposta se perdeu na rede): devolve a venda gravada, sem gravar outra.
      const [same] = await tx
        .select({ id: s.id, number: s.number, totalCents: s.totalCents, changeCents: s.changeCents, userId: s.userId, status: s.status, requestHash: s.requestHash })
        .from(s)
        .where(and(eq(s.companyId, companyId), eq(s.requestId, input.requestId)))
        .limit(1);
      if (same) {
        if (same.userId !== session.userId) throw new SaleError("Esta tentativa de venda pertence a outra pessoa. Atualize a página.");
        if (same.requestHash !== hash) {
          throw new SaleError(`Esta tentativa já registrou a venda nº ${same.number} com outro conteúdo. Confira a venda nº ${same.number} antes de vender de novo.`);
        }
        return { id: same.id, number: same.number, totalCents: same.totalCents, changeCents: same.changeCents, replayed: true, canceled: same.status === "canceled" };
      }
    }
    if (!register) throw new SaleError("Abra o caixa antes de vender.");

    if (input.customerId) {
      const [c] = await tx
        .select({ id: schema.customers.id })
        .from(schema.customers)
        .where(and(eq(schema.customers.companyId, companyId), eq(schema.customers.id, input.customerId)));
      if (!c) throw new SaleError("Cliente não encontrado.");
    }

    if (input.professionalId) {
      const [p] = await tx
        .select({ id: schema.professionals.id })
        .from(schema.professionals)
        .where(and(eq(schema.professionals.companyId, companyId), eq(schema.professionals.id, input.professionalId)));
      if (!p) throw new SaleError("Profissional não encontrado.");
    }

    const productIds = [...new Set(input.items.filter((i) => i.kind === "product").map((i) => i.id))];
    const serviceIds = [...new Set(input.items.filter((i) => i.kind === "service").map((i) => i.id))];
    const [products, services] = await Promise.all([
      productIds.length
        ? tx
            .select()
            .from(schema.products)
            .where(
              and(
                eq(schema.products.companyId, companyId),
                eq(schema.products.active, true),
                inArray(schema.products.id, productIds),
              ),
            )
        : [],
      serviceIds.length
        ? tx
            .select()
            .from(schema.services)
            .where(
              and(
                eq(schema.services.companyId, companyId),
                eq(schema.services.active, true),
                inArray(schema.services.id, serviceIds),
              ),
            )
        : [],
    ]);
    const productMap = new Map(products.map((p) => [p.id, p]));
    const serviceMap = new Map(services.map((x) => [x.id, x]));

    const changed = new Map<string, CurrentPrice>();
    const checkPrice = (item: (typeof input.items)[number], current: { id: string; name: string; priceCents: number }) => {
      if (item.shownPriceCents !== current.priceCents) {
        changed.set(`${item.kind}:${item.id}`, { kind: item.kind, id: current.id, name: current.name, priceCents: current.priceCents });
      }
    };
    const lines = input.items.map((item) => {
      if (item.kind === "product") {
        const p = productMap.get(item.id);
        if (!p) throw new SaleError("Um dos produtos não existe mais ou está inativo.");
        checkPrice(item, p);
        return {
          kind: "product" as const,
          productId: p.id,
          serviceId: null,
          description: p.name,
          unit: p.unit,
          quantity: item.quantity,
          unitPriceCents: p.priceCents,
          totalCents: lineTotalCents(item.quantity, p.priceCents),
        };
      }
      const sv = serviceMap.get(item.id);
      if (!sv) throw new SaleError("Um dos serviços não existe mais ou está inativo.");
      checkPrice(item, sv);
      return {
        kind: "service" as const,
        productId: null,
        serviceId: sv.id,
        description: sv.name,
        unit: "UN",
        quantity: item.quantity,
        unitPriceCents: sv.priceCents,
        totalCents: lineTotalCents(item.quantity, sv.priceCents),
      };
    });

    // Item por item, e antes de conferir o pagamento: dois preços que mudaram e se compensam dão o mesmo total.
    if (changed.size) throw new PriceChangedError([...changed.values()]);

    const error = validateSale(lines, input.discountCents, input.payments);
    if (error) throw new SaleError(error);

    const subtotalCents = lines.reduce((acc, l) => acc + l.totalCents, 0);
    const totalCents = subtotalCents - input.discountCents;
    const paidCents = input.payments.reduce((acc, p) => acc + p.amountCents, 0);
    const changeCents = paidCents - totalCents;

    const creditCents = creditAmount(input.payments);
    if (creditCents > 0) {
      if (!allowCredit) throw new SaleError("Seu acesso não permite vender no crediário, ou o módulo está desligado em Configurações.");
      const problem = validateCredit(creditCents, input.credit, input.customerId);
      if (problem) throw new SaleError(problem);
    }

    const [{ next }] = await tx
      .select({ next: sql<number>`coalesce(max(${s.number}), 0)::int + 1` })
      .from(s)
      .where(eq(s.companyId, companyId));

    const [sale] = await tx
      .insert(s)
      .values({
        companyId,
        number: next,
        cashRegisterId: register.id,
        customerId: input.customerId,
        userId: session.userId,
        professionalId: input.professionalId,
        subtotalCents,
        discountCents: input.discountCents,
        totalCents,
        changeCents,
        creditCents,
        notes: input.notes,
        requestId: input.requestId,
        requestHash: hash,
      })
      .returning({ id: s.id, number: s.number });

    let professionalId = input.professionalId;
    if (input.appointmentId) {
      const appt = await linkAppointmentToSale(tx, companyId, input.appointmentId, sale.id);
      // Sem escolha no PDV, o faturamento vai para quem fez o atendimento.
      if (!professionalId) {
        professionalId = appt.professionalId;
        await tx.update(s).set({ professionalId: appt.professionalId }).where(eq(s.id, sale.id));
      }
    }

    let rates = { commissionBps: 0, productCommissionBps: 0 };
    if (professionalId) {
      // O vínculo da agenda já está resolvido. Uma edição concorrente da taxa
      // termina antes desta leitura ou aguarda o commit completo da venda.
      const pr = schema.professionals;
      const [locked] = await tx.select({ commissionBps: pr.commissionBps, productCommissionBps: pr.productCommissionBps })
        .from(pr).where(and(eq(pr.companyId, companyId), eq(pr.id, professionalId))).for("share");
      if (!locked) throw new SaleError("Profissional não encontrado.");
      rates = locked;
    }
    const commissions = saleCommissions(lines, totalCents, rates);
    await tx.insert(schema.saleItems).values(lines.map((l, i) => ({ ...l, ...commissions[i], companyId, saleId: sale.id })));
    if (input.payments.length) {
      await tx
        .insert(schema.salePayments)
        .values(input.payments.map((p) => ({ ...p, companyId, saleId: sale.id })));
    }

    if (creditCents > 0) {
      await insertInstallments(tx, {
        companyId,
        userId: session.userId,
        saleId: sale.id,
        saleNumber: sale.number,
        customerId: input.customerId!,
        amountCents: creditCents,
        credit: input.credit!,
      });
    }

    await moveStock(tx, companyId, session.userId, sale.id, lines, -1, "venda");

    return { id: sale.id, number: sale.number, totalCents, changeCents, replayed: false, canceled: false };
  });
}


/** Soma as quantidades por produto e aplica no estoque (sign -1 = saída, +1 = devolução). */
async function moveStock(
  tx: Tx,
  companyId: string,
  userId: string,
  saleId: string,
  lines: { productId: string | null; quantity: string }[],
  sign: 1 | -1,
  reason: "venda" | "cancelamento_venda",
) {
  const perProduct = new Map<string, number>();
  for (const l of lines) {
    if (!l.productId) continue;
    perProduct.set(l.productId, (perProduct.get(l.productId) ?? 0) + Math.round(Number(l.quantity) * 1000));
  }
  // Ordem fixa das travas de estoque (id do produto), igual às compras: evita deadlock entre transações.
  await lockProducts(tx, companyId, [...perProduct.keys()]);
  for (const [productId, milli] of perProduct) {
    const qty = ((sign * milli) / 1000).toFixed(3);
    // Produto apagado depois da venda: não há estoque para devolver.
    const [exists] = await tx
      .select({ id: schema.products.id })
      .from(schema.products)
      .where(and(eq(schema.products.companyId, companyId), eq(schema.products.id, productId)));
    if (!exists) continue;
    await applyStockMove(tx, { companyId, productId, quantity: qty, reason, saleId, userId });
  }
}

/** Cancela a venda e devolve os produtos ao estoque. Só enquanto o caixa da venda estiver aberto. */
export async function cancelSale(session: SessionPayload & { permissions: readonly string[] | null }, saleId: string, reason: string) {
  const companyId = session.companyId;
  await db.transaction(async (tx) => {
    const [found] = await tx
      .select({ cashRegisterId: s.cashRegisterId })
      .from(s)
      .where(and(eq(s.companyId, companyId), eq(s.id, saleId)));
    if (!found) throw new SaleError("Venda não encontrada.");
    // Mesma ordem de travas da venda e do fechamento: primeiro o caixa, depois a venda. Assim o
    // fechamento não calcula o esperado com uma venda que está sendo cancelada (e vice-versa).
    const [register] = await tx
      .select({ status: schema.cashRegisters.status })
      .from(schema.cashRegisters)
      .where(and(eq(schema.cashRegisters.companyId, companyId), eq(schema.cashRegisters.id, found.cashRegisterId)))
      .for("update");
    if (register?.status !== "open") throw new SaleError("O caixa desta venda já foi fechado; não é possível cancelar.");

    const [sale] = await tx
      .select({ id: s.id, status: s.status, cashRegisterId: s.cashRegisterId })
      .from(s)
      .where(and(eq(s.companyId, companyId), eq(s.id, saleId)))
      .for("update");
    if (!sale) throw new SaleError("Venda não encontrada.");
    if (sale.status === "canceled") throw new SaleError("Esta venda já foi cancelada.");
    if (!(await removeInstallments(tx, companyId, sale.id))) {
      throw new SaleError("Esta venda já tem parcela do crediário recebida. Desfaça o recebimento em Crediário antes de cancelar.");
    }

    const before = (await getCashSummary(companyId, sale.cashRegisterId, tx)).expectedCashCents;
    await tx
      .update(s)
      .set({ status: "canceled", canceledAt: new Date(), canceledBy: session.userId, cancelReason: reason })
      .where(eq(s.id, sale.id));

    // O dinheiro devolvido sai da gaveta: se uma sangria já levou esse dinheiro, a gaveta ficaria negativa.
    // Só bloqueia quando o cancelamento tira dinheiro da gaveta; Pix ou cartão não mexem nela, mesmo com
    // um saldo negativo antigo.
    const { expectedCashCents } = await getCashSummary(companyId, sale.cashRegisterId, tx);
    if (expectedCashCents < 0 && expectedCashCents < before) {
      if (!can(session, "faturamento")) {
        // Fechamento às cegas: o valor que falta revelaria o esperado na gaveta.
        throw new SaleError("Não há dinheiro suficiente na gaveta para devolver esta venda. Chame o responsável pelo caixa.");
      }
      const falta = (-expectedCashCents / 100).toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
      throw new SaleError(
        `Faltam ${falta} na gaveta para devolver o dinheiro desta venda (já saiu em sangria). Desfaça a sangria ou registre um suprimento no Caixa e cancele de novo.`,
      );
    }

    const items = await tx
      .select({ productId: schema.saleItems.productId, quantity: schema.saleItems.quantity })
      .from(schema.saleItems)
      .where(eq(schema.saleItems.saleId, sale.id));
    await moveStock(tx, companyId, session.userId, sale.id, items, 1, "cancelamento_venda");
    // Se veio da agenda, o atendimento volta a poder ser cobrado.
    await unlinkSaleFromAppointment(tx, companyId, sale.id);
  });
}

/** Quais vendas a pessoa pode abrir. Nulo = todas da empresa. */
export type SaleScope = { userId: string; since: Date } | null;

/** Quem não vê o faturamento só alcança as próprias vendas das últimas 24 horas (reimprimir, emitir nota). */
export function saleScope(who: Access & { userId: string }): SaleScope {
  return can(who, "faturamento") ? null : { userId: who.userId, since: new Date(Date.now() - 24 * 60 * 60_000) };
}

function inScope(scope: SaleScope | undefined) {
  return scope ? and(eq(s.userId, scope.userId), gte(s.createdAt, scope.since)) : undefined;
}

/** A venda (ou a venda desta nota) está ao alcance da pessoa? Usado antes de agir sobre ela. */
export async function canReachSale(who: Access & { userId: string; companyId: string }, ref: { saleId: string } | { docId: string }) {
  if (!canOpenSales(who)) return false;
  const d = schema.fiscalDocuments;
  const mine = and(eq(s.companyId, who.companyId), inScope(saleScope(who)));
  const [row] =
    "saleId" in ref
      ? await db.select({ id: s.id }).from(s).where(and(mine, eq(s.id, ref.saleId))).limit(1)
      : await db.select({ id: s.id }).from(d).innerJoin(s, eq(s.id, d.saleId)).where(and(mine, eq(d.companyId, who.companyId), eq(d.id, ref.docId))).limit(1);
  return Boolean(row);
}

export type SalesFilter = { from?: Date; to?: Date; cashRegisterId?: string; scope?: SaleScope };

function salesWhere(companyId: string, filter: SalesFilter) {
  const conds: (SQL | undefined)[] = [eq(s.companyId, companyId), inScope(filter.scope)];
  if (filter.from) conds.push(gte(s.createdAt, filter.from));
  if (filter.to) conds.push(lt(s.createdAt, filter.to));
  if (filter.cashRegisterId) conds.push(eq(s.cashRegisterId, filter.cashRegisterId));
  return and(...conds);
}

export async function listSales(companyId: string, filter: SalesFilter = {}, page: Page = { limit: 500, offset: 0 }) {
  const query = db
    .select({
      id: s.id,
      number: s.number,
      createdAt: s.createdAt,
      status: s.status,
      totalCents: s.totalCents,
      customerName: schema.customers.name,
      methods: sql<string[]>`coalesce((select array_agg(distinct p.method::text) from sale_payments p where p.sale_id = "sales"."id"), '{}')`,
    })
    .from(s)
    .leftJoin(schema.customers, eq(schema.customers.id, s.customerId))
    .where(salesWhere(companyId, filter))
    .orderBy(desc(s.createdAt), desc(s.id))
    .$dynamic();
  return fromPage(query, page);
}

/** Totais do filtro inteiro, não só da página mostrada. */
export async function salesTotals(companyId: string, filter: SalesFilter = {}) {
  const [row] = await db
    .select({
      rows: sql<number>`count(*)::int`,
      completed: sql<number>`(count(*) filter (where ${s.status} = 'completed'))::int`,
      total: sql<string>`coalesce(sum(${s.totalCents}) filter (where ${s.status} = 'completed'), 0)::bigint`,
    })
    .from(s)
    .where(salesWhere(companyId, filter));
  return { rows: row.rows, completed: row.completed, totalCents: Number(row.total) };
}

export async function getSale(companyId: string, id: string, scope: SaleScope = null) {
  const [sale] = await db
    .select({
      sale: s,
      customerName: schema.customers.name,
      userName: schema.users.name,
    })
    .from(s)
    .leftJoin(schema.customers, eq(schema.customers.id, s.customerId))
    .leftJoin(schema.users, eq(schema.users.id, s.userId))
    .where(and(eq(s.companyId, companyId), eq(s.id, id), inScope(scope)))
    .limit(1);
  if (!sale) return null;
  const f = schema.financeEntries;
  const [items, payments, register, installments] = await Promise.all([
    db.select().from(schema.saleItems).where(eq(schema.saleItems.saleId, id)),
    db.select().from(schema.salePayments).where(eq(schema.salePayments.saleId, id)),
    db
      .select({ status: schema.cashRegisters.status })
      .from(schema.cashRegisters)
      .where(eq(schema.cashRegisters.id, sale.sale.cashRegisterId)),
    // Parcela recebida em partes ocupa mais de uma linha: aqui volta a ser uma só, como foi combinada na venda.
    sale.sale.creditCents > 0
      ? db
          .select({
            installment: f.installment,
            installments: f.installments,
            dueDate: sql<string>`min(${f.dueDate})::text`,
            amountCents: sql<number>`sum(${f.amountCents})::int`,
            openCents: sql<number>`coalesce(sum(${f.amountCents}) filter (where ${f.paidDate} is null), 0)::int`,
          })
          .from(f)
          .where(and(eq(f.companyId, companyId), eq(f.saleId, id)))
          .groupBy(f.installment, f.installments)
          .orderBy(f.installment)
      : [],
  ]);
  return { ...sale, items, payments, installments, cashOpen: register[0]?.status === "open" };
}
