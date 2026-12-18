"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { requireSession } from "@/server/auth";
import { cancelProduction, produce } from "@/server/production";
import { StockError } from "@/server/stock";
import { formToObject, type FormState } from "@/lib/validators";
import { isUuid } from "@/lib/ids";

function refresh() {
  revalidatePath("/producao", "layout");
  revalidatePath("/estoque", "layout");
  revalidatePath("/produtos", "layout");
  revalidatePath("/painel");
}

/** Qualquer usuário registra produção (o padeiro); estornar é só para dono/administrador. */
export async function produceAction(_prev: FormState, form: FormData): Promise<FormState> {
  const session = await requireSession();
  const values = formToObject(form);
  let id: string;
  try {
    id = (await produce(session, values)).id;
  } catch (err) {
    if (err instanceof StockError) return { message: err.message, values };
    throw err;
  }
  refresh();
  redirect(`/producao/${id}?nova=1`);
}

export async function cancelProductionAction(id: string) {
  const session = await requireSession();
  if (session.role === "staff" || !isUuid(id)) return;
  try {
    await cancelProduction(session, id);
  } catch (err) {
    if (!(err instanceof StockError)) throw err;
  }
  refresh();
  redirect(`/producao/${id}`);
}
