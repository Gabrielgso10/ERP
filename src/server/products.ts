import "server-only";
import { and, asc, eq, ilike, or, sql } from "drizzle-orm";
import { db, schema } from "@/db";
import { type Page, countRows, fromPage, plain } from "@/server/paging";
import { normalizeText } from "@/lib/search";

const t = schema.products;
/** Mesmo critério do PDV: ativo e marcado para venda (insumo fica de fora). */
const forSale = and(eq(t.active, true), eq(t.sellable, true));

function productsWhere(companyId: string, q: string | undefined, onlyForSale: boolean) {
  const term = q?.trim();
  const filter = term
    ? or(ilike(t.name, `%${term}%`), ilike(t.sku, `%${term}%`), ilike(t.barcode, `%${term}%`), ilike(t.category, `%${term}%`))
    : undefined;
  return and(eq(t.companyId, companyId), filter, onlyForSale ? forSale : undefined);
}

export async function listProducts(companyId: string, q: string | undefined, onlyForSale: boolean, page: Page) {
  return fromPage(db.select().from(t).where(productsWhere(companyId, q, onlyForSale)).orderBy(asc(t.name), asc(t.id)).$dynamic(), page);
}

export async function countProducts(companyId: string, q: string | undefined, onlyForSale: boolean) {
  return countRows(t, productsWhere(companyId, q, onlyForSale));
}

/** Poucos produtos que combinam com o texto (nome sem acento, código ou código de barras), para os campos de busca. */
export async function searchProducts(companyId: string, q: string, onlyForSale: boolean, limit = 20) {
  const term = normalizeText(q);
  const name = plain(t.name);
  return db
    .select({ id: t.id, name: t.name })
    .from(t)
    .where(
      and(
        eq(t.companyId, companyId),
        onlyForSale ? forSale : undefined,
        term ? or(sql`position(${term} in ${name}) > 0`, sql`lower(${t.sku}) = ${term}`, eq(t.barcode, term)) : undefined,
      ),
    )
    // Quem começa com o texto digitado vem primeiro.
    .orderBy(sql`position(${term} in ${name}) <> 1`, asc(t.name))
    .limit(limit);
}

export async function getProduct(companyId: string, id: string, onlyForSale = false) {
  const [row] = await db.select().from(t).where(and(eq(t.companyId, companyId), eq(t.id, id), onlyForSale ? forSale : undefined)).limit(1);
  return row ?? null;
}
