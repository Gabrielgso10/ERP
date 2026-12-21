"use server";

import { revalidatePath } from "next/cache";
import { requireManager, requireSession } from "@/server/auth";
import { cancelDocument, emitForSale, FiscalError } from "@/server/fiscal/emit";
import { isUuid } from "@/lib/ids";
import type { FormState } from "@/lib/validators";

/** Qualquer usuário que vende pode emitir a nota da venda. */
export async function emitDocumentAction(saleId: string, kind: "nfce" | "nfse"): Promise<FormState> {
  const session = await requireSession();
  if (!isUuid(saleId)) return { message: "Venda não encontrada" };
  try {
    const doc = await emitForSale(session, saleId, kind);
    revalidatePath(`/vendas/${saleId}`);
    revalidatePath("/notas");
    return { ok: doc.status !== "rejeitado", message: doc.message ?? undefined };
  } catch (err) {
    if (err instanceof FiscalError) return { message: err.message };
    console.error(err);
    return { message: "Erro inesperado ao emitir a nota. Tente de novo." };
  }
}

/** Cancelar nota: só dono/gerente, com justificativa de 15+ caracteres. */
export async function cancelDocumentAction(docId: string, saleId: string, _prev: FormState, form: FormData): Promise<FormState> {
  const session = await requireManager();
  if (!isUuid(docId)) return { message: "Nota não encontrada" };
  try {
    await cancelDocument(session, docId, String(form.get("reason") ?? ""));
    revalidatePath(`/vendas/${saleId}`);
    revalidatePath("/notas");
    return { ok: true, message: "Nota cancelada." };
  } catch (err) {
    if (err instanceof FiscalError) return { message: err.message };
    console.error(err);
    return { message: "Erro inesperado ao cancelar a nota." };
  }
}
