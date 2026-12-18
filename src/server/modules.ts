import "server-only";
import { redirect } from "next/navigation";
import { hasModule, type ModuleKey } from "@/lib/segments";
import { getCurrentCompany, requireManager, requireSession } from "./auth";

/** Página de um módulo desligado na empresa volta para o painel. */
export async function requireModule(key: ModuleKey) {
  const session = await requireSession();
  const company = await getCurrentCompany();
  if (!hasModule(company, key)) redirect("/painel");
  return { session, company };
}

/** Financeiro e relatórios: módulo ligado e usuário dono/administrador. */
export async function requireManagerModule(key: ModuleKey) {
  const session = await requireManager();
  const company = await getCurrentCompany();
  if (!hasModule(company, key)) redirect("/painel");
  return { session, company };
}
