/** O preço do cadastro mudou com a venda aberta: nada é gravado até quem vende confirmar o preço novo. */
import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

describe.skipIf(!process.env.DATABASE_URL)("preço que mudou durante a venda", async () => {
  const { db, schema: t } = await import("@/db");
  const { eq } = await import("drizzle-orm");
  const { createSale, PriceChangedError } = await import("@/server/sales");
  const companyId = randomUUID(), a = randomUUID(), b = randomUUID(), service = randomUUID();
  const session = { companyId, userId: null as unknown as string, role: "owner" as const, permissions: null, name: "Teste", ver: 1 };
  const item = (kind: "product" | "service", id: string, shownPriceCents: number) => ({ kind, id, quantity: "1", shownPriceCents });
  const cash = (amountCents: number) => [{ method: "dinheiro" as const, amountCents }];
  const setPrice = (id: string, priceCents: number) => db.update(t.products).set({ priceCents }).where(eq(t.products.id, id));

  /** Tenta vender, espera a recusa e confere que venda, itens, pagamentos e estoque ficaram como estavam. */
  async function refused(items: ReturnType<typeof item>[], amountCents: number) {
    const state = async () => ({
      sales: await db.$count(t.sales, eq(t.sales.companyId, companyId)),
      items: await db.$count(t.saleItems, eq(t.saleItems.companyId, companyId)),
      payments: await db.$count(t.salePayments, eq(t.salePayments.companyId, companyId)),
      moves: await db.$count(t.stockMovements, eq(t.stockMovements.companyId, companyId)),
      stock: (await db.select({ q: t.products.stockQty }).from(t.products).where(eq(t.products.companyId, companyId)).orderBy(t.products.name)).map((r) => r.q),
    });
    const before = await state();
    const error = await createSale(session, { items, payments: cash(amountCents) }).then(() => null, (e: unknown) => e);
    expect(error).toBeInstanceOf(PriceChangedError);
    expect(await state()).toEqual(before);
    return (error as InstanceType<typeof PriceChangedError>).prices;
  }

  beforeAll(async () => {
    await db.insert(t.companies).values({ id: companyId, name: "Preço" });
    await db.insert(t.cashRegisters).values({ companyId });
    await db.insert(t.products).values([{ companyId, id: a, name: "A", priceCents: 1000, stockQty: "10" }, { companyId, id: b, name: "B", priceCents: 500, stockQty: "10" }]);
    await db.insert(t.services).values({ companyId, id: service, name: "Corte", priceCents: 3000 });
  });
  beforeEach(async () => {
    await setPrice(a, 1000);
    await setPrice(b, 500);
  });
  afterAll(async () => {
    for (const table of [t.stockMovements, t.sales, t.cashRegisters]) await db.delete(table).where(eq(table.companyId, companyId));
    await db.delete(t.companies).where(eq(t.companies.id, companyId));
  });

  it("alta e queda são recusadas, mesmo com dinheiro de sobra, e o preço novo confirmado passa", async () => {
    await setPrice(a, 1500);
    expect(await refused([item("product", a, 1000)], 2000)).toEqual([{ kind: "product", id: a, name: "A", priceCents: 1500 }]);
    const sale = await createSale(session, { items: [item("product", a, 1500)], payments: cash(2000) });
    expect(sale).toMatchObject({ totalCents: 1500, changeCents: 500 });
    await setPrice(a, 800);
    expect(await refused([item("product", a, 1000)], 1000)).toMatchObject([{ priceCents: 800 }]);
  });

  it("dois preços trocados com o mesmo total também são recusados", async () => {
    await setPrice(a, 500);
    await setPrice(b, 1000);
    const prices = await refused([item("product", a, 1000), item("product", b, 500)], 1500);
    expect(prices.map((p) => [p.name, p.priceCents])).toEqual([["A", 500], ["B", 1000]]);
  });

  it("serviço segue a mesma regra", async () => {
    expect(await refused([item("service", service, 2500), item("product", a, 1000)], 5000)).toEqual([{ kind: "service", id: service, name: "Corte", priceCents: 3000 }]);
  });
});
