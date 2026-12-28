"use server";

import { revalidatePath } from "next/cache";
import { requirePermission } from "@/server/auth";
import { removeLogo, saveLogo, saveTheme } from "@/server/branding";
import { isTheme } from "@/lib/themes";
import type { FormState } from "@/lib/validators";

export async function setThemeAction(theme: string): Promise<FormState> {
  const session = await requirePermission("configuracoes");
  if (!isTheme(theme)) return { message: "Tema inválido." };
  await saveTheme(session.companyId, theme);
  revalidatePath("/", "layout");
  return { ok: true, message: "Tema aplicado para toda a equipe." };
}

export async function saveLogoAction(form: FormData): Promise<FormState> {
  const session = await requirePermission("configuracoes");
  const file = form.get("logo");
  if (!(file instanceof File) || file.size === 0) return { message: "Escolha uma imagem." };
  const error = await saveLogo(session.companyId, Buffer.from(await file.arrayBuffer()));
  if (error) return { message: error };
  revalidatePath("/", "layout");
  return { ok: true, message: "Logo salva. Ela já aparece para toda a equipe." };
}

export async function removeLogoAction(): Promise<FormState> {
  const session = await requirePermission("configuracoes");
  await removeLogo(session.companyId);
  revalidatePath("/", "layout");
  return { ok: true, message: "Logo removida." };
}
