"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { requireSession } from "@/server/auth";
import { receiveInstallment, undoReceipt } from "@/server/credit";
import { parseMoneyToCents } from "@/lib/format";
import { isUuid } from "@/lib/ids";
import { can } from "@/lib/permissions";
import { formToObject, type FormState } from "@/lib/validators";

const NO_ACCESS = "Seu acesso não permite receber no crediário.";

function refresh() {
  revalidatePath("/crediario", "layout");
  revalidatePath("/financeiro", "layout");
  revalidatePath("/caixa");
  revalidatePath("/painel");
}

const receiveSchema = z.object({
  method: z.enum(["dinheiro", "pix", "cartao_debito", "cartao_credito", "outro"]),
  rest: z.enum(["aberto", "desconto"]).default("aberto"),
});

const validRevision = (v: unknown): v is number => Number.isInteger(v) && (v as number) >= 0;

/** `revision` é a da parcela na tela: se ela mudou desde então, o servidor recusa. */
export async function receiveInstallmentAction(id: string, revision: number, _prev: FormState, form: FormData): Promise<FormState> {
  const session = await requireSession();
  if (!can(session, "crediario")) return { message: NO_ACCESS };
  const values = formToObject(form);
  if (!isUuid(id) || !validRevision(revision)) return { message: "Parcela não encontrada.", values };
  const parsed = receiveSchema.safeParse(values);
  if (!parsed.success) return { errors: { method: "Escolha a forma" }, values };
  const amountCents = parseMoneyToCents(values.amount);
  if (amountCents == null || amountCents < 0) return { errors: { amount: "Informe o valor recebido" }, values };
  const result = await receiveInstallment(session, { id, revision, amountCents, ...parsed.data });
  if (!result.ok) return { message: result.message, values };
  refresh();
  return result;
}

export async function undoReceiptAction(id: string, revision: number): Promise<FormState> {
  const session = await requireSession();
  if (!can(session, "crediario")) return { message: NO_ACCESS };
  if (!isUuid(id) || !validRevision(revision)) return { message: "Parcela não encontrada." };
  const result = await undoReceipt(session, { id, revision });
  if (result.ok) refresh();
  return result;
}
