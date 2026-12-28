import type { PosProduct } from "./pos";

/** Produto como lista de valores: sem repetir o nome dos campos em milhares de itens, a página fica mais leve. */
export type PackedProduct = [id: string, name: string, priceCents: number, stockQty: number, barcode: string | null, sku: string | null, unit?: string];

export function packProducts(products: (Omit<PosProduct, "stockQty"> & { stockQty: string | number })[]): PackedProduct[] {
  return products.map((p) => {
    const row: PackedProduct = [p.id, p.name, p.priceCents, Number(p.stockQty), p.barcode, p.sku];
    // "UN" é quase sempre a unidade: só as outras viajam.
    if (p.unit !== "UN") row.push(p.unit);
    return row;
  });
}

export function unpackProducts(rows: PackedProduct[]): PosProduct[] {
  return rows.map(([id, name, priceCents, stockQty, barcode, sku, unit = "UN"]) => ({ id, name, unit, priceCents, stockQty, barcode, sku }));
}
