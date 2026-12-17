import "server-only";
import { and, asc, eq, ilike, or } from "drizzle-orm";
import { db, schema } from "@/db";

const t = schema.customers;

/** Todas as funções exigem companyId: é assim que garantimos o isolamento entre empresas. */
export async function listCustomers(companyId: string, q?: string) {
  const term = q?.trim();
  const filter = term
    ? or(ilike(t.name, `%${term}%`), ilike(t.document, `%${term}%`), ilike(t.phone, `%${term.replace(/\D/g, "") || term}%`))
    : undefined;
  return db
    .select()
    .from(t)
    .where(and(eq(t.companyId, companyId), filter))
    .orderBy(asc(t.name))
    .limit(200);
}

export async function getCustomer(companyId: string, id: string) {
  const [row] = await db
    .select()
    .from(t)
    .where(and(eq(t.companyId, companyId), eq(t.id, id)))
    .limit(1);
  return row ?? null;
}
