"use server";

import { revalidatePath } from "next/cache";
import { requireSession } from "@/server/auth";
import { cancelSale, SaleError } from "@/server/sales";
import { isUuid } from "@/lib/ids";
import { formToObject, type FormState } from "@/lib/validators";

export async function cancelSaleAction(id: string, _prev: FormState, form: FormData): Promise<FormState> {
  const values = formToObject(form);
  const session = await requireSession();
  if (session.role === "staff") return { message: "Só o dono ou um administrador pode cancelar vendas.", values };
  const reason = (values.reason ?? "").trim();
  if (reason.length < 3) return { errors: { reason: "Informe o motivo do cancelamento" }, values };
  if (!isUuid(id)) return { message: "Venda não encontrada.", values };
  try {
    await cancelSale(session, id, reason);
  } catch (err) {
    if (err instanceof SaleError) return { message: err.message, values };
    throw err;
  }
  revalidatePath("/vendas");
  revalidatePath(`/vendas/${id}`);
  revalidatePath("/caixa");
  revalidatePath("/produtos");
  revalidatePath("/agenda", "layout");
  return { ok: true, message: "Venda cancelada e estoque devolvido." };
}
