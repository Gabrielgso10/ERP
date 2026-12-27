import "server-only";
import { and, asc, eq, ilike, or } from "drizzle-orm";
import { db, schema } from "@/db";

const t = schema.products;
/** Mesmo critério do PDV: ativo e marcado para venda (insumo fica de fora). */
const forSale = and(eq(t.active, true), eq(t.sellable, true));

export async function listProducts(companyId: string, q?: string, onlyForSale = false) {
  const term = q?.trim();
  const filter = term
    ? or(ilike(t.name, `%${term}%`), ilike(t.sku, `%${term}%`), ilike(t.barcode, `%${term}%`), ilike(t.category, `%${term}%`))
    : undefined;
  return db.select().from(t).where(and(eq(t.companyId, companyId), filter, onlyForSale ? forSale : undefined)).orderBy(asc(t.name)).limit(200);
}

export async function getProduct(companyId: string, id: string, onlyForSale = false) {
  const [row] = await db.select().from(t).where(and(eq(t.companyId, companyId), eq(t.id, id), onlyForSale ? forSale : undefined)).limit(1);
  return row ?? null;
}
