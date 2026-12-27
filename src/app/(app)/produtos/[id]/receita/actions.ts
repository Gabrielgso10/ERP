"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { requireSession } from "@/server/auth";
import { can } from "@/lib/permissions";
import { deleteRecipe, saveRecipe } from "@/server/production";
import { StockError } from "@/server/stock";
import type { FormState } from "@/lib/validators";
import { isUuid } from "@/lib/ids";

export async function saveRecipeAction(productId: string, _prev: FormState, form: FormData): Promise<FormState> {
  const session = await requireSession();
  if (!can(session, "ficha_tecnica")) return { message: "Seu acesso não permite mexer na ficha técnica." };
  if (!isUuid(productId)) return { message: "Produto não encontrado." };
  let payload: unknown;
  try {
    payload = JSON.parse(String(form.get("payload") ?? ""));
  } catch {
    return { message: "Não foi possível ler a receita. Recarregue a página." };
  }
  try {
    await saveRecipe(session.companyId, productId, payload);
  } catch (err) {
    if (err instanceof StockError) return { message: err.message };
    throw err;
  }
  revalidatePath("/producao", "layout");
  revalidatePath(`/produtos/${productId}`, "layout");
  return { ok: true, message: "Ficha técnica salva." };
}

export async function deleteRecipeAction(productId: string) {
  const session = await requireSession();
  if (can(session, "ficha_tecnica") && isUuid(productId)) await deleteRecipe(session.companyId, productId);
  revalidatePath("/producao", "layout");
  redirect(`/produtos/${productId}`);
}
