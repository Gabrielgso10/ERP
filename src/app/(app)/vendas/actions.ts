"use server";

import { revalidatePath } from "next/cache";
import { requireSession } from "@/server/auth";
import { can } from "@/lib/permissions";
import { cancelSale, canReachSale, SaleError } from "@/server/sales";
import { isUuid } from "@/lib/ids";
import { formToObject, type FormState } from "@/lib/validators";

export async function cancelSaleAction(id: string, _prev: FormState, form: FormData): Promise<FormState> {
  const values = formToObject(form);
  const session = await requireSession();
  if (!can(session, "cancelar_vendas")) return { message: "Seu acesso não permite cancelar vendas.", values };
  const reason = (values.reason ?? "").trim();
  if (reason.length < 3) return { errors: { reason: "Informe o motivo do cancelamento" }, values };
  if (!isUuid(id) || !(await canReachSale(session, { saleId: id }))) return { message: "Venda não encontrada.", values };
  try {
    await cancelSale(session, id, reason);
  } catch (err) {
    if (err instanceof SaleError) return { message: err.message, values };
    throw err;
  }
  revalidatePath("/vendas");
  revalidatePath(`/vendas/${id}`);
  revalidatePath("/caixa");
  revalidatePath("/crediario", "layout");
  revalidatePath("/financeiro", "layout");
  revalidatePath("/produtos");
  revalidatePath("/agenda", "layout");
  return { ok: true, message: "Venda cancelada e estoque devolvido." };
}
