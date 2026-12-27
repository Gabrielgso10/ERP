"use server";

import { revalidatePath } from "next/cache";
import { requireSession } from "@/server/auth";
import { can } from "@/lib/permissions";
import { cancelSale, canReachSale, SaleError } from "@/server/sales";
import { isUuid } from "@/lib/ids";
import type { FormState } from "@/lib/validators";

export async function cancelSaleAction(id: string, _prev: FormState, form: FormData): Promise<FormState> {
  const session = await requireSession();
  if (!can(session, "cancelar_vendas")) return { message: "Seu acesso não permite cancelar vendas." };
  const reason = String(form.get("reason") ?? "").trim();
  if (reason.length < 3) return { errors: { reason: "Informe o motivo do cancelamento" } };
  if (!isUuid(id) || !(await canReachSale(session, { saleId: id }))) return { message: "Venda não encontrada." };
  try {
    await cancelSale(session, id, reason);
  } catch (err) {
    if (err instanceof SaleError) return { message: err.message };
    throw err;
  }
  revalidatePath("/vendas");
  revalidatePath(`/vendas/${id}`);
  revalidatePath("/caixa");
  revalidatePath("/produtos");
  revalidatePath("/agenda", "layout");
  return { ok: true, message: "Venda cancelada e estoque devolvido." };
}
