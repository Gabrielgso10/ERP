"use server";

import { randomUUID } from "node:crypto";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { and, eq, gte, isNull } from "drizzle-orm";
import { db, schema } from "@/db";
import { requireSession } from "@/server/auth";
import { buildInstallments, financeEntrySchema, settleSchema } from "@/lib/finance";
import { formToObject, zodErrors, type FormState } from "@/lib/validators";
import { isUuid } from "@/lib/ids";
import { can } from "@/lib/permissions";
import { todayISO } from "@/lib/format";

const f = schema.financeEntries;

/** Parcela do crediário só muda na tela Crediário, que cuida do caixa e do restante da venda. */
const notFromSale = isNull(f.saleId);
const FROM_SALE = "Conta não encontrada, já quitada ou parcela do crediário (essas se recebem em Crediário).";

async function financeSession() {
  const session = await requireSession();
  return can(session, "financeiro") ? session : null;
}

function refresh() {
  revalidatePath("/financeiro", "layout");
  revalidatePath("/painel");
}

async function validCustomer(companyId: string, id: string | null) {
  if (!id) return null;
  const [c] = await db
    .select({ id: schema.customers.id })
    .from(schema.customers)
    .where(and(eq(schema.customers.companyId, companyId), eq(schema.customers.id, id)));
  return c ? c.id : null;
}

/** Cria (com parcelas/recorrência) ou edita uma conta. */
export async function saveEntry(id: string | null, _prev: FormState, form: FormData): Promise<FormState> {
  const session = await financeSession();
  if (!session) return { message: "Seu acesso não permite mexer no financeiro." };
  const values = formToObject(form);
  const parsed = financeEntrySchema.safeParse(values);
  if (!parsed.success) return { errors: zodErrors(parsed.error), values };
  const data = parsed.data;
  const customerId = data.type === "receber" ? await validCustomer(session.companyId, data.customerId) : null;
  const common = {
    type: data.type,
    description: data.description,
    category: data.category,
    counterparty: data.counterparty,
    customerId,
    notes: data.notes,
  };

  if (id) {
    if (!isUuid(id)) return { message: "Conta não encontrada", values };
    const updated = await db
      .update(f)
      .set({ ...common, amountCents: data.amount, dueDate: data.dueDate })
      .where(and(eq(f.id, id), eq(f.companyId, session.companyId), notFromSale))
      .returning({ id: f.id });
    if (updated.length === 0) return { message: FROM_SALE, values };
    refresh();
    redirect(`/financeiro/${id}`);
  }

  const count = data.mode === "unica" ? 1 : data.count;
  if (data.mode !== "unica" && count < 2) return { errors: { count: "Informe 2 ou mais" }, values };
  const parts = buildInstallments({
    amountCents: data.amount,
    firstDueDate: data.dueDate,
    count,
    mode: data.mode === "repetir" ? "repetir" : "parcelar",
  });
  const groupId = parts.length > 1 ? randomUUID() : null;
  // "Já paga" vale só para a primeira parcela (ex.: entrada à vista).
  const paidDate = data.paidNow ? (data.paidDate ?? todayISO()) : null;
  await db.insert(f).values(
    parts.map((p, i) => ({
      ...common,
      companyId: session.companyId,
      createdBy: session.userId,
      amountCents: p.amountCents,
      dueDate: p.dueDate,
      groupId,
      installment: p.installment,
      installments: parts.length,
      description: data.description,
      ...(i === 0 && paidDate ? { paidDate, paidAmountCents: p.amountCents, paymentMethod: data.paymentMethod } : {}),
    })),
  );
  refresh();
  redirect(`/financeiro?tipo=${data.type}`);
}

/** Dar baixa: marca como paga/recebida. */
export async function settleEntry(id: string, _prev: FormState, form: FormData): Promise<FormState> {
  const session = await financeSession();
  if (!session) return { message: "Seu acesso não permite mexer no financeiro." };
  const values = formToObject(form);
  const parsed = settleSchema.safeParse(values);
  if (!parsed.success) return { errors: zodErrors(parsed.error), values };
  if (!isUuid(id)) return { message: "Conta não encontrada" };
  const updated = await db
    .update(f)
    .set({ paidDate: parsed.data.paidDate, paidAmountCents: parsed.data.paidAmount, paymentMethod: parsed.data.paymentMethod })
    .where(and(eq(f.id, id), eq(f.companyId, session.companyId), isNull(f.paidDate), notFromSale))
    .returning({ id: f.id, type: f.type });
  if (updated.length === 0) return { message: FROM_SALE };
  refresh();
  return { ok: true, message: updated[0].type === "pagar" ? "Pagamento registrado." : "Recebimento registrado." };
}

/** Desfaz a baixa (lançou por engano). */
export async function reopenEntry(id: string) {
  const session = await financeSession();
  if (!session || !isUuid(id)) return;
  await db
    .update(f)
    .set({ paidDate: null, paidAmountCents: null, paymentMethod: null })
    .where(and(eq(f.id, id), eq(f.companyId, session.companyId), notFromSale));
  refresh();
}

/** Exclui a conta; com `scope = "seguintes"`, também as próximas parcelas em aberto do mesmo grupo. */
export async function deleteEntry(id: string, scope: "esta" | "seguintes" = "esta") {
  const session = await financeSession();
  if (!session || !isUuid(id)) redirect("/financeiro");
  const [entry] = await db
    .select({ id: f.id, type: f.type, groupId: f.groupId, dueDate: f.dueDate })
    .from(f)
    .where(and(eq(f.id, id), eq(f.companyId, session.companyId), notFromSale));
  if (entry) {
    await db.delete(f).where(eq(f.id, entry.id));
    if (scope === "seguintes" && entry.groupId) {
      await db
        .delete(f)
        .where(
          and(
            eq(f.companyId, session.companyId),
            eq(f.groupId, entry.groupId),
            gte(f.dueDate, entry.dueDate),
            isNull(f.paidDate),
          ),
        );
    }
  }
  refresh();
  redirect(`/financeiro?tipo=${entry?.type ?? "receber"}`);
}
