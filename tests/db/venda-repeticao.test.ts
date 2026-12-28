/**
 * Venda repetida pela rede: a resposta de "finalizar" se perde depois de a venda ser gravada e o PDV tenta
 * de novo. Com a mesma chave de repetição, a segunda tentativa devolve a venda gravada e não lança nada
 * (venda, itens, pagamentos, estoque) de novo.
 */
import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

describe.skipIf(!process.env.DATABASE_URL)("venda com chave de repetição", async () => {
  const { db, schema: t } = await import("@/db");
  const { eq } = await import("drizzle-orm");
  const { createSale, SaleError } = await import("@/server/sales");
  const companyId = randomUUID(), product = randomUUID(), seller = randomUUID(), other = randomUUID();
  const session = (userId: string) => ({ companyId, userId, role: "staff" as const, permissions: ["vender"], name: "Caixa", ver: 1 });
  const sale = (requestId?: string | null) => ({
    items: [{ kind: "product" as const, id: product, quantity: "1", shownPriceCents: 1690 }],
    payments: [{ method: "dinheiro" as const, amountCents: 2000 }],
    requestId,
  });
  const state = async () => ({
    sales: await db.$count(t.sales, eq(t.sales.companyId, companyId)),
    items: await db.$count(t.saleItems, eq(t.saleItems.companyId, companyId)),
    payments: await db.$count(t.salePayments, eq(t.salePayments.companyId, companyId)),
    moves: await db.$count(t.stockMovements, eq(t.stockMovements.companyId, companyId)),
    stock: (await db.select({ q: t.products.stockQty }).from(t.products).where(eq(t.products.id, product)))[0].q,
  });

  beforeAll(async () => {
    await db.insert(t.companies).values({ id: companyId, name: "Repetição" });
    await db.insert(t.users).values([
      { id: seller, companyId, name: "Caixa", email: `caixa-${seller}@exemplo.test`, passwordHash: "x", role: "staff", permissions: ["vender"] },
      { id: other, companyId, name: "Outro", email: `outro-${other}@exemplo.test`, passwordHash: "x", role: "staff", permissions: ["vender"] },
    ]);
    await db.insert(t.cashRegisters).values({ companyId });
    await db.insert(t.products).values({ companyId, id: product, name: "Pão", priceCents: 1690, stockQty: "100" });
  });
  afterAll(async () => {
    for (const table of [t.stockMovements, t.sales, t.cashRegisters, t.users]) await db.delete(table).where(eq(table.companyId, companyId));
    await db.delete(t.companies).where(eq(t.companies.id, companyId));
  });

  it("a mesma chave duas vezes grava uma venda só e baixa o estoque uma vez", async () => {
    const key = randomUUID();
    const before = await state();
    const first = await createSale(session(seller), sale(key));
    const after = await state();
    const again = await createSale(session(seller), sale(key));
    expect(first.replayed).toBe(false);
    expect(again).toMatchObject({ id: first.id, number: first.number, totalCents: 1690, changeCents: 310, replayed: true });
    expect(await state()).toEqual(after);
    expect(after.sales - before.sales).toBe(1);
    expect(Number(before.stock) - Number(after.stock)).toBe(1);
  });

  it("duas tentativas ao mesmo tempo com a mesma chave também gravam uma só", async () => {
    const key = randomUUID();
    const before = await state();
    const results = await Promise.all([1, 2, 3].map(() => createSale(session(seller), sale(key))));
    expect(new Set(results.map((r) => r.id)).size).toBe(1);
    expect(results.filter((r) => !r.replayed)).toHaveLength(1);
    const after = await state();
    expect(after.sales - before.sales).toBe(1);
    expect(after.moves - before.moves).toBe(1);
  });

  it("chaves diferentes (ou sem chave) são vendas diferentes", async () => {
    const before = await state();
    await createSale(session(seller), sale(randomUUID()));
    await createSale(session(seller), sale(randomUUID()));
    await createSale(session(seller), sale(null));
    await createSale(session(seller), sale(undefined));
    expect((await state()).sales - before.sales).toBe(4);
  });

  it("a chave de outra pessoa não devolve a venda dela", async () => {
    const key = randomUUID();
    await createSale(session(seller), sale(key));
    const before = await state();
    await expect(createSale(session(other), sale(key))).rejects.toBeInstanceOf(SaleError);
    expect(await state()).toEqual(before);
  });

  it("caixa fechado depois de gravar: repetir ainda devolve a venda, sem pedir para abrir o caixa", async () => {
    const key = randomUUID();
    const first = await createSale(session(seller), sale(key));
    await db.update(t.cashRegisters).set({ status: "closed", closedAt: new Date() }).where(eq(t.cashRegisters.companyId, companyId));
    try {
      await expect(createSale(session(seller), sale(key))).resolves.toMatchObject({ id: first.id, replayed: true });
      await expect(createSale(session(seller), sale(randomUUID()))).rejects.toThrow(/Abra o caixa/);
    } finally {
      await db.insert(t.cashRegisters).values({ companyId });
    }
  });

  it("chave que não é UUID é recusada antes de gravar", async () => {
    const before = await state();
    await expect(createSale(session(seller), sale("nao-e-uuid"))).rejects.toBeInstanceOf(SaleError);
    expect(await state()).toEqual(before);
  });
});
