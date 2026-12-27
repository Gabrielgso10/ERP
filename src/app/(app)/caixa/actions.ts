"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { and, eq } from "drizzle-orm";
import { z } from "zod";
import { db, schema } from "@/db";
import { requireSession } from "@/server/auth";
import { getCashSummary } from "@/server/cash";
import { parseMoneyToCents } from "@/lib/format";
import { formToObject, type FormState } from "@/lib/validators";

function moneyField(value: string | undefined, label: string, { required = false } = {}) {
  if (!value || value.trim() === "") return required ? { error: `Informe ${label}` } : { cents: 0 };
  const cents = parseMoneyToCents(value);
  if (cents == null || cents < 0) return { error: `${label[0].toUpperCase()}${label.slice(1)} inválido` };
  return { cents };
}

function isUniqueViolation(err: unknown) {
  const e = err as { code?: string; cause?: { code?: string } };
  return e?.code === "23505" || e?.cause?.code === "23505";
}

function refresh() {
  revalidatePath("/caixa");
  revalidatePath("/pdv");
  revalidatePath("/painel");
}

export async function openCash(_prev: FormState, form: FormData): Promise<FormState> {
  const session = await requireSession();
  const values = formToObject(form);
  const opening = moneyField(values.opening, "o valor de abertura");
  if ("error" in opening) return { errors: { opening: opening.error! }, values };
  try {
    await db.insert(schema.cashRegisters).values({
      companyId: session.companyId,
      openedBy: session.userId,
      openingCents: opening.cents,
    });
  } catch (err) {
    if (isUniqueViolation(err)) return { message: "Já existe um caixa aberto." };
    throw err;
  }
  refresh();
  return { ok: true, message: "Caixa aberto." };
}

const movementSchema = z.object({ type: z.enum(["suprimento", "sangria"]) });

export async function addCashMovement(_prev: FormState, form: FormData): Promise<FormState> {
  const session = await requireSession();
  const values = formToObject(form);
  const type = movementSchema.safeParse(values);
  if (!type.success) return { message: "Tipo inválido", values };
  const amount = moneyField(values.amount, "o valor", { required: true });
  if ("error" in amount || !amount.cents) return { errors: { amount: amount.error ?? "Informe o valor" }, values };
  // Trava o caixa aberto, como venda e fechamento: o movimento não entra num caixa que está fechando.
  const saved = await db.transaction(async (tx) => {
    const [register] = await tx
      .select({ id: schema.cashRegisters.id })
      .from(schema.cashRegisters)
      .where(and(eq(schema.cashRegisters.companyId, session.companyId), eq(schema.cashRegisters.status, "open")))
      .for("update");
    if (!register) return false;
    await tx.insert(schema.cashMovements).values({
      companyId: session.companyId,
      cashRegisterId: register.id,
      type: type.data.type,
      amountCents: amount.cents,
      notes: values.notes?.trim() || null,
      userId: session.userId,
    });
    return true;
  });
  if (!saved) return { message: "Nenhum caixa aberto." };
  refresh();
  return { ok: true, message: type.data.type === "sangria" ? "Sangria registrada." : "Suprimento registrado." };
}

export async function closeCash(_prev: FormState, form: FormData): Promise<FormState> {
  const session = await requireSession();
  const values = formToObject(form);
  const counted = moneyField(values.counted, "o dinheiro contado", { required: true });
  if ("error" in counted) return { errors: { counted: counted.error! }, values };

  const closed = await db.transaction(async (tx) => {
    const [register] = await tx
      .select({ id: schema.cashRegisters.id })
      .from(schema.cashRegisters)
      .where(and(eq(schema.cashRegisters.companyId, session.companyId), eq(schema.cashRegisters.status, "open")))
      .for("update");
    if (!register) return null;
    const summary = await getCashSummary(session.companyId, register.id, tx);
    await tx
      .update(schema.cashRegisters)
      .set({
        status: "closed",
        closedAt: new Date(),
        closedBy: session.userId,
        expectedCashCents: summary.expectedCashCents,
        countedCashCents: counted.cents,
        notes: values.notes?.trim() || null,
      })
      .where(eq(schema.cashRegisters.id, register.id));
    return register.id;
  });
  if (!closed) return { message: "Nenhum caixa aberto." };
  refresh();
  redirect(`/caixa/${closed}`);
}
