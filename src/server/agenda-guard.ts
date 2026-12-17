import "server-only";
import { redirect } from "next/navigation";
import { hasAgenda } from "@/lib/config";
import { getCurrentCompany, requireSession } from "./auth";

/** Agenda e profissionais só existem para negócios de serviço (salão, barbearia). */
export async function requireAgenda() {
  const session = await requireSession();
  const company = await getCurrentCompany();
  if (!hasAgenda(company.segment)) redirect("/painel");
  return { session, company };
}
