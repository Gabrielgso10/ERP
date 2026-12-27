"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { and, eq } from "drizzle-orm";
import { z } from "zod";
import { db, schema } from "@/db";
import { requireSession } from "@/server/auth";
import { cancelCashMovement, getCashSummary, registerCashMovement } from "@/server/cash";
import { can, isManager } from "@/lib/permissions";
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

const NO_CASH = "Seu acesso não permite mexer no caixa.";

function refresh() {
  revalidatePath("/caixa");
  revalidatePath("/pdv");
  revalidatePath("/painel");
}

export async function openCash(_prev: FormState, form: FormData): Promise<FormState> {
  const session = await requireSession();
  if (!can(session, "caixa")) return { message: NO_CASH };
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
    if (isUniqueViolation(err)) return { message: "Já existe um caixa aberto.", values };
    throw err;
  }
  refresh();
  return { ok: true, message: "Caixa aberto." };
}

const movementSchema = z.object({ type: z.enum(["suprimento", "sangria"]) });

export async function addCashMovement(_prev: FormState, form: FormData): Promise<FormState> {
  const session = await requireSession();
  if (!can(session, "caixa")) return { message: NO_CASH };
  const values = formToObject(form);
  const type = movementSchema.safeParse(values);
  if (!type.success) return { message: "Tipo inválido", values };
  const amount = moneyField(values.amount, "o valor", { required: true });
  if ("error" in amount || !amount.cents) return { errors: { amount: amount.error ?? "Informe o valor" }, values };
  const result = await registerCashMovement({
    companyId: session.companyId,
    userId: session.userId,
    type: type.data.type,
    amountCents: amount.cents,
    notes: values.notes?.trim() || null,
    // O valor esperado revela quanto foi vendido em dinheiro.
    hideExpected: !can(session, "faturamento"),
  });
  if (!result.ok) return { errors: type.data.type === "sangria" ? { amount: result.message } : undefined, message: result.message, values };
  refresh();
  return { ok: true, message: type.data.type === "sangria" ? "Sangria registrada." : "Suprimento registrado." };
}

export async function undoCashMovement(_prev: FormState, form: FormData): Promise<FormState> {
  const session = await requireSession();
  if (!can(session, "caixa")) return { message: NO_CASH };
  const id = String(form.get("id") ?? "");
  if (!/^[0-9a-f-]{36}$/i.test(id)) return { message: "Movimento inválido." };
  const result = await cancelCashMovement({
    companyId: session.companyId,
    userId: session.userId,
    manager: isManager(session.role),
    movementId: id,
  });
  if (!result.ok) return { message: result.message };
  refresh();
  return { ok: true, message: "Movimento desfeito." };
}

export async function closeCash(_prev: FormState, form: FormData): Promise<FormState> {
  const session = await requireSession();
  if (!can(session, "caixa")) return { message: NO_CASH };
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
  redirect(can(session, "faturamento") ? `/caixa/${closed}` : "/caixa?fechado=1");
}
