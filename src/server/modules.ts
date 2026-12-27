import "server-only";
import { redirect } from "next/navigation";
import { hasModule, type ModuleKey } from "@/lib/segments";
import type { Permission } from "@/lib/permissions";
import { getCurrentCompany, requireManager, requirePermission } from "./auth";

/** Módulo ligado na empresa e pessoa com a permissão; senão volta para o painel. */
export async function requireModule(key: ModuleKey, permission: Permission) {
  const session = await requirePermission(permission);
  const company = await getCurrentCompany();
  if (!hasModule(company, key)) redirect("/painel");
  return { session, company };
}

/** Módulo ligado e usuário dono/gerente. */
export async function requireManagerModule(key: ModuleKey) {
  const session = await requireManager();
  const company = await getCurrentCompany();
  if (!hasModule(company, key)) redirect("/painel");
  return { session, company };
}
