import "server-only";
import { and, asc, eq, ilike, or } from "drizzle-orm";
import { db, schema } from "@/db";

const t = schema.products;

export async function listProducts(companyId: string, q?: string) {
  const term = q?.trim();
  const filter = term
    ? or(ilike(t.name, `%${term}%`), ilike(t.sku, `%${term}%`), ilike(t.barcode, `%${term}%`), ilike(t.category, `%${term}%`))
    : undefined;
  return db.select().from(t).where(and(eq(t.companyId, companyId), filter)).orderBy(asc(t.name)).limit(200);
}

export async function getProduct(companyId: string, id: string) {
  const [row] = await db.select().from(t).where(and(eq(t.companyId, companyId), eq(t.id, id))).limit(1);
  return row ?? null;
}
