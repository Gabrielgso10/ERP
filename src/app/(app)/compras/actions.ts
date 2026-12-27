"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { requireSession, getCurrentCompany } from "@/server/auth";
import { cancelPurchase, createPurchase, receivePurchase, updatePurchase } from "@/server/purchases";
import { StockError } from "@/server/stock";
import { hasModule } from "@/lib/segments";
import { formToObject, type FormState } from "@/lib/validators";
import { isUuid } from "@/lib/ids";

async function managerOnly() {
  const session = await requireSession();
  return session.role === "staff" || !hasModule(await getCurrentCompany(), "compras") ? null : session;
}

function refresh() {
  revalidatePath("/compras", "layout");
  revalidatePath("/estoque", "layout");
  revalidatePath("/produtos", "layout");
  revalidatePath("/financeiro", "layout");
  revalidatePath("/painel");
}

/** O formulário manda o pedido inteiro em JSON no campo "payload". */
export async function savePurchaseAction(id: string | null, _prev: FormState, form: FormData): Promise<FormState> {
  const session = await managerOnly();
  if (!session) return { message: "Só o dono ou um administrador pode lançar compras." };
  let payload: unknown;
  try {
    payload = JSON.parse(String(form.get("payload") ?? ""));
  } catch {
    return { message: "Não foi possível ler o pedido. Recarregue a página." };
  }
  let target: string;
  try {
    if (id) {
      if (!isUuid(id)) return { message: "Compra não encontrada." };
      await updatePurchase(session, id, payload as never);
      target = id;
    } else {
      target = (await createPurchase(session, payload as never)).id;
    }
  } catch (err) {
    if (err instanceof StockError) return { message: err.message };
    throw err;
  }
  refresh();
  redirect(`/compras/${target}`);
}

export async function receivePurchaseAction(id: string, _prev: FormState, form: FormData): Promise<FormState> {
  const session = await managerOnly();
  const values = formToObject(form);
  if (!session) return { message: "Só o dono ou um administrador pode dar entrada em compras.", values };
  if (!isUuid(id)) return { message: "Compra não encontrada.", values };
  const company = await getCurrentCompany();
  try {
    await receivePurchase(session, id, values, { createPayables: hasModule(company, "financeiro") });
  } catch (err) {
    if (err instanceof StockError) return { message: err.message, values };
    throw err;
  }
  refresh();
  redirect(`/compras/${id}?${values.closeBalance === "1" ? "encerrada" : "recebida"}=1`);
}

export async function cancelPurchaseAction(id: string, _prev: FormState, form: FormData): Promise<FormState> {
  const values = formToObject(form);
  const session = await managerOnly();
  if (!session) return { message: "Só o dono ou um administrador pode cancelar compras.", values };
  const reason = (values.reason ?? "").trim();
  if (reason.length < 3) return { errors: { reason: "Explique o motivo" }, values };
  if (!isUuid(id)) return { message: "Compra não encontrada.", values };
  try {
    await cancelPurchase(session, id, reason);
  } catch (err) {
    if (err instanceof StockError) return { message: err.message, values };
    throw err;
  }
  refresh();
  redirect(`/compras/${id}`);
}
