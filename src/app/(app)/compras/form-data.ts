import "server-only";
import { and, asc, eq } from "drizzle-orm";
import { db, schema } from "@/db";
import { lastCosts } from "@/server/purchases";
import type { PurchaseProduct } from "./purchase-form";

/** Fornecedores e produtos ativos para o formulário de compra. */
export async function purchaseFormData(companyId: string) {
  const p = schema.products;
  const s = schema.suppliers;
  const [suppliers, products, costs] = await Promise.all([
    db.select({ id: s.id, name: s.name }).from(s).where(and(eq(s.companyId, companyId), eq(s.active, true))).orderBy(asc(s.name)),
    db
      .select({ id: p.id, name: p.name, unit: p.unit, costCents: p.costCents, stockQty: p.stockQty, sellable: p.sellable, sku: p.sku, barcode: p.barcode })
      .from(p)
      .where(and(eq(p.companyId, companyId), eq(p.active, true)))
      .orderBy(asc(p.name))
      .limit(5000),
    lastCosts(companyId),
  ]);
  const list: PurchaseProduct[] = products.map((x) => ({ ...x, lastCostCents: costs.get(x.id) ?? null }));
  return { suppliers, products: list, costs };
}
