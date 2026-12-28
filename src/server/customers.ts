import "server-only";
import { and, asc, eq, ilike, or, sql } from "drizzle-orm";
import { db, schema } from "@/db";
import { type Page, countRows, fromPage, plain } from "@/server/paging";
import { normalizeText } from "@/lib/search";

const t = schema.customers;

/** Todas as funções exigem companyId: é assim que garantimos o isolamento entre empresas. */
function customersWhere(companyId: string, q?: string) {
  const term = q?.trim();
  const filter = term
    ? or(ilike(t.name, `%${term}%`), ilike(t.document, `%${term}%`), ilike(t.phone, `%${term.replace(/\D/g, "") || term}%`))
    : undefined;
  return and(eq(t.companyId, companyId), filter);
}

export async function listCustomers(companyId: string, q: string | undefined, page: Page) {
  return fromPage(db.select().from(t).where(customersWhere(companyId, q)).orderBy(asc(t.name), asc(t.id)).$dynamic(), page);
}

export async function countCustomers(companyId: string, q?: string) {
  return countRows(t, customersWhere(companyId, q));
}

/** Poucos clientes ativos que combinam com o texto (nome sem acento ou telefone), para os campos de busca. */
export async function searchCustomers(companyId: string, q: string, byPhone: boolean, limit = 20) {
  const term = normalizeText(q);
  const digits = term.replace(/\D/g, "");
  const name = plain(t.name);
  return db
    .select({ id: t.id, name: t.name, phone: t.phone })
    .from(t)
    .where(
      and(
        eq(t.companyId, companyId),
        eq(t.active, true),
        term ? or(sql`position(${term} in ${name}) > 0`, byPhone && digits.length >= 4 ? ilike(t.phone, `%${digits}%`) : undefined) : undefined,
      ),
    )
    // Quem começa com o texto digitado vem primeiro.
    .orderBy(sql`position(${term} in ${name}) <> 1`, asc(t.name))
    .limit(limit);
}

/** Cliente já escolhido em um formulário, mesmo que hoje esteja inativo. */
export async function customerOption(companyId: string, id: string | null | undefined) {
  if (!id) return null;
  const [row] = await db.select({ id: t.id, name: t.name, phone: t.phone }).from(t).where(and(eq(t.companyId, companyId), eq(t.id, id))).limit(1);
  return row ?? null;
}

export async function getCustomer(companyId: string, id: string) {
  const [row] = await db
    .select()
    .from(t)
    .where(and(eq(t.companyId, companyId), eq(t.id, id)))
    .limit(1);
  return row ?? null;
}
