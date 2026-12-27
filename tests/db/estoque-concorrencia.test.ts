/** Entregas simultâneas com os mesmos produtos em ordens opostas não podem travar uma à outra (deadlock). */
import { afterAll, describe, expect, it, vi } from "vitest";
import { randomUUID } from "node:crypto";

vi.mock("server-only", () => ({}));

const hasDb = Boolean(process.env.DATABASE_URL);

describe.skipIf(!hasDb)("estoque sob concorrência", async () => {
  const { db, schema } = await import("@/db");
  const { eq, inArray } = await import("drizzle-orm");
  const { createPurchase, receivePurchase } = await import("@/server/purchases");
  const companyId = randomUUID();
  const session = { companyId, userId: null as unknown as string, role: "owner" as const, name: "Teste", ver: 1 };

  afterAll(async () => {
    await db.delete(schema.stockMovements).where(eq(schema.stockMovements.companyId, companyId));
    await db.delete(schema.purchaseItems).where(eq(schema.purchaseItems.companyId, companyId));
    await db.delete(schema.purchases).where(eq(schema.purchases.companyId, companyId));
    await db.delete(schema.products).where(eq(schema.products.companyId, companyId));
    await db.delete(schema.companies).where(eq(schema.companies.id, companyId));
  });

  it("recebe pedidos A+B e B+A ao mesmo tempo sem deadlock e com o saldo certo", async () => {
    await db.insert(schema.companies).values({ id: companyId, name: "Teste concorrência" });
    const products = await db
      .insert(schema.products)
      .values([
        { companyId, name: "Farinha" },
        { companyId, name: "Açúcar" },
      ])
      .returning({ id: schema.products.id });
    const [a, b] = products.map((p) => p.id);
    const order = (ids: string[]) =>
      createPurchase(session, {
        orderDate: "2026-12-27",
        freight: "0",
        discount: "0",
        items: ids.map((productId) => ({ productId, quantity: "1", unitCost: "2,00" })),
      });
    const rounds = 6;
    for (let round = 0; round < rounds; round++) {
      const [p1, p2] = await Promise.all([order([a, b]), order([b, a])]);
      const receive = async (id: string) => {
        const items = await db.select().from(schema.purchaseItems).where(eq(schema.purchaseItems.purchaseId, id));
        const raw: Record<string, string> = { receivedDate: "2026-12-27", payment: "nada", revision: "0" };
        for (const item of items) raw["qty-" + item.id] = "1";
        return receivePurchase(session, id, raw, { createPayables: false });
      };
      await Promise.all([receive(p1.id), receive(p2.id)]);
    }
    const rows = await db.select({ qty: schema.products.stockQty }).from(schema.products).where(inArray(schema.products.id, [a, b]));
    expect(rows.map((r) => Number(r.qty))).toEqual([rounds * 2, rounds * 2]);
  });
});
