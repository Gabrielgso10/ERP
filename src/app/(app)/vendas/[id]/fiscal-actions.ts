"use server";

import { revalidatePath } from "next/cache";
import { requirePermission, requireSession } from "@/server/auth";
import {
  cancelDocument,
  contingencyWithNewNumber,
  emitForSale,
  FiscalError,
  recordManualCheck,
  retryUncertain,
  type ManualCheck,
  transmitContingency,
} from "@/server/fiscal/emit";
import { canReachSale } from "@/server/sales";
import { canOperateFiscal } from "@/lib/permissions";
import { isUuid } from "@/lib/ids";
import { formToObject, type FormState } from "@/lib/validators";

const NO_FISCAL = "Seu acesso permite ver a nota, mas não emitir nem reenviar.";

/** Emite quem opera notas (canOperateFiscal) e alcança a venda (saleScope). */
export async function emitDocumentAction(saleId: string, kind: "nfce" | "nfse"): Promise<FormState> {
  const session = await requireSession();
  if (!canOperateFiscal(session)) return { message: NO_FISCAL };
  if ((kind !== "nfce" && kind !== "nfse") || !isUuid(saleId) || !(await canReachSale(session, { saleId }))) return { message: "Venda não encontrada" };
  try {
    const doc = await emitForSale(session, saleId, kind);
    revalidatePath(`/vendas/${saleId}`);
    revalidatePath("/notas");
    return { ok: doc.status !== "rejeitado" && doc.status !== "erro", message: doc.message ?? undefined };
  } catch (err) {
    if (err instanceof FiscalError) return { message: err.message };
    console.error(err);
    return { message: "Erro inesperado ao emitir a nota. Tente de novo." };
  }
}

/** Cancelar nota: exige a permissão própria e justificativa de 15+ caracteres. */
export async function cancelDocumentAction(docId: string, saleId: string, _prev: FormState, form: FormData): Promise<FormState> {
  const values = formToObject(form);
  const session = await requirePermission("cancelar_notas");
  if (!isUuid(docId)) return { message: "Nota não encontrada", values };
  try {
    await cancelDocument(session, docId, values.reason ?? "");
    revalidatePath(`/vendas/${saleId}`);
    revalidatePath("/notas");
    return { ok: true, message: "Nota cancelada." };
  } catch (err) {
    revalidatePath(`/vendas/${saleId}`);
    revalidatePath("/notas");
    revalidatePath("/painel");
    if (err instanceof FiscalError) return { message: err.message, values };
    console.error(err);
    return { message: "Erro inesperado ao cancelar a nota.", values };
  }
}

/** Quem vende transmite uma nota que alcança. O lote da empresa exige a permissão de notas fiscais. */
export async function transmitContingencyAction(docId?: string): Promise<FormState> {
  const session = docId === undefined ? await requirePermission("notas") : await requireSession();
  if (!canOperateFiscal(session)) return { message: NO_FISCAL };
  if (docId !== undefined && (!isUuid(docId) || !(await canReachSale(session, { docId })))) return { message: "Nota não encontrada" };
  try {
    const r = await transmitContingency(session, docId);
    revalidatePath("/notas");
    revalidatePath("/painel");
    revalidatePath("/vendas", "layout");
    const total = r.authorized + r.stillPending + r.rejected;
    if (!total) return { ok: true, message: "Nenhuma nota em contingência para transmitir." };
    const parts = [
      r.authorized && `${r.authorized} autorizada(s)`,
      r.stillPending && `${r.stillPending} ainda sem comunicação com a SEFAZ`,
      r.rejected && `${r.rejected} recusada(s): veja o motivo na nota`,
    ].filter(Boolean);
    return { ok: r.rejected === 0 && r.stillPending === 0, message: `Transmissão: ${parts.join(", ")}.` };
  } catch (err) {
    if (err instanceof FiscalError) return { message: err.message };
    console.error(err);
    return { message: "Erro inesperado ao transmitir as notas." };
  }
}

function refresh() {
  revalidatePath("/notas");
  revalidatePath("/painel");
  revalidatePath("/vendas", "layout");
}

async function run(fn: () => Promise<{ status: string; message: string | null }>): Promise<FormState> {
  try {
    const doc = await fn();
    refresh();
    return { ok: doc.status === "autorizado" || doc.status === "contingencia" || doc.status === "erro", message: doc.message ?? undefined };
  } catch (err) {
    if (err instanceof FiscalError) return { message: err.message };
    console.error(err);
    return { message: "Erro inesperado. Atualize a página e confira a nota." };
  }
}

/** Nota sem resposta da SEFAZ: reenviar com a mesma chave (qualquer usuário que vende). */
export async function retryUncertainAction(docId: string): Promise<FormState> {
  const session = await requireSession();
  if (!canOperateFiscal(session)) return { message: NO_FISCAL };
  if (!isUuid(docId) || !(await canReachSale(session, { docId }))) return { message: "Nota não encontrada" };
  return run(() => retryUncertain(session, docId));
}

/** Cliente não pode esperar: contingência com número novo (qualquer usuário que vende). */
export async function contingencyNewNumberAction(docId: string): Promise<FormState> {
  const session = await requireSession();
  if (!canOperateFiscal(session)) return { message: NO_FISCAL };
  if (!isUuid(docId) || !(await canReachSale(session, { docId }))) return { message: "Nota não encontrada" };
  return run(() => contingencyWithNewNumber(session, docId));
}

/** Conferência manual registrada por quem pode cancelar notas depois de consultar a chave no portal oficial. */
export async function manualCheckAction(docId: string, saleId: string, _prev: FormState, form: FormData): Promise<FormState> {
  const session = await requirePermission("cancelar_notas");
  if (!isUuid(docId)) return { message: "Nota não encontrada" };
  const result = String(form.get("result") ?? "");
  const justification = String(form.get("justification") ?? "");
  const protocol = String(form.get("protocol") ?? "");
  let input: ManualCheck;
  if (result === "autorizada" || result === "cancelada") input = { result, protocol, justification };
  else if (result === "nao_consta" || result === "cancelamento_nao_registrado") input = { result, justification };
  else return { message: "Escolha o resultado da conferência." };
  try {
    await recordManualCheck(session, docId, input);
    revalidatePath(`/vendas/${saleId}`);
    refresh();
    return { ok: true, message: "Conferência registrada." };
  } catch (err) {
    if (err instanceof FiscalError) return { message: err.message };
    console.error(err);
    return { message: "Erro inesperado ao registrar a conferência." };
  }
}
