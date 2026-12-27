"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { requireSession } from "@/server/auth";
import { cancelProduction, produce } from "@/server/production";
import { StockError } from "@/server/stock";
import { formToObject, type FormState } from "@/lib/validators";
import { isUuid } from "@/lib/ids";
import { can } from "@/lib/permissions";

function refresh() {
  revalidatePath("/producao", "layout");
  revalidatePath("/estoque", "layout");
  revalidatePath("/produtos", "layout");
  revalidatePath("/painel");
}

/** Quem tem a permissão registra produção (o padeiro); estornar exige também "excluir". */
export async function produceAction(_prev: FormState, form: FormData): Promise<FormState> {
  const session = await requireSession();
  const values = formToObject(form);
  if (!can(session, "producao")) return { message: "Seu acesso não permite registrar produção.", values };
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
  if (!can(session, "producao") || !can(session, "excluir") || !isUuid(id)) return;
  try {
    await cancelProduction(session, id);
  } catch (err) {
    if (!(err instanceof StockError)) throw err;
  }
  refresh();
  redirect(`/producao/${id}`);
}
