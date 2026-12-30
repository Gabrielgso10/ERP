import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { eq, inArray } from "drizzle-orm";
import { todayISO } from "@/lib/format";

vi.mock("server-only", () => ({}));

describe.skipIf(!process.env.DATABASE_URL)("Estoque parado", async () => {
  const { db, schema: s } = await import("@/db");
  const { stockPosition, stockTotals } = await import("@/server/stock");
  const companyId = randomUUID();
  const other = randomUUID();
  const filter = { situacao: "parado" as const, today: "2026-04-01", idleDays: 90 };
  const old = new Date("2026-01-02T02:59:59Z"); // 01/01 em Brasília
  const recent = new Date("2026-01-02T03:00:00Z");
  const initial = new Date("2025-12-01T12:00:00Z");

  beforeAll(async () => {
    await db.insert(s.companies).values([{ id: companyId, name: "A" }, { id: other, name: "B", idleStockDays: 30 }]);
  });
  afterAll(async () => {
    for (const t of [s.fiscalDocuments, s.stockMovements, s.sales, s.cashRegisters, s.productions, s.recipeItems, s.purchaseItems, s.purchases, s.products, s.users]) {
      await db.delete(t).where(inArray(t.companyId, [companyId, other]));
    }
    await db.delete(s.companies).where(inArray(s.companies.id, [companyId, other]));
  });

  it("corta no dia civil, separa saldo sem histórico e restringe valores", async () => {
    const [a,b,c,zero,negative,foreign] = await db.insert(s.products).values(
      ["0.125", "1", "1", "0", "-1", "2"].map((stockQty,i) => ({
        companyId: i === 5 ? other : companyId, name: "Limite " + i, stockQty, costCents: 1004, category: "Limite",
      })),
    ).returning();
    await db.insert(s.stockMovements).values([a,b,zero,negative,foreign].map((p) => ({
      companyId: p.companyId, productId: p.id, reason: "estoque_inicial" as const, quantity: "1", createdAt: p === b ? recent : old,
    })));
    const f = { ...filter, category: "Limite" };
    expect(await stockPosition(companyId, f)).toMatchObject([{ id: a.id, days: 90, sinceEntry: true, costCents: 0 }]);
    expect(await stockTotals(companyId, f)).toMatchObject({ count: 1, valueCents: 0 });
    expect(await stockTotals(companyId, { ...f, costs: true })).toMatchObject({ count: 1, valueCents: 126 });
    expect(await stockPosition(companyId, { ...f, idleDays: 89 })).toHaveLength(2);
    expect(await stockPosition(companyId, { ...f, situacao: "desconhecido" })).toMatchObject([{ id: c.id }]);
    expect(await stockPosition(other, f)).toMatchObject([{ id: foreign.id }]);
  });

  it("mantém a última saída após meses sem saldo e valoriza só a reposição de ontem", async () => {
    const saida = new Date("2025-09-13T15:00:00Z");
    const ontem = new Date("2026-03-31T15:00:00Z");
    const [p] = await db.insert(s.products).values({ companyId, name: "Reposição", stockQty: "0", costCents: 800 }).returning();
    const [cash] = await db.insert(s.cashRegisters).values({
      companyId, status: "closed", openedAt: new Date("2025-09-13T12:00:00Z"), closedAt: new Date("2025-09-13T21:00:00Z"),
    }).returning();
    const [sale] = await db.insert(s.sales).values({
      companyId, cashRegisterId: cash.id, number: 26, status: "completed", createdAt: saida, subtotalCents: 1000, totalCents: 1000,
    }).returning();
    const item = { companyId, productId: p.id };
    await db.insert(s.stockMovements).values([
      { ...item, reason: "estoque_inicial", quantity: "1", createdAt: new Date("2025-09-01T15:00:00Z") },
      { ...item, reason: "venda", quantity: "-1", saleId: sale.id, createdAt: saida },
    ]);
    const f = { ...filter, q: "Reposição", costs: true };
    expect(await stockPosition(companyId, { ...f, today: "2026-03-30" })).toHaveLength(0);

    const [purchase] = await db.insert(s.purchases).values({
      companyId, number: 26, status: "recebido", orderDate: "2026-03-31", receivedDate: "2026-03-31", totalCents: 3750,
    }).returning();
    await db.insert(s.stockMovements).values({ ...item, reason: "compra", quantity: "3", purchaseId: purchase.id, createdAt: ontem });
    await db.update(s.products).set({ stockQty: "3", costCents: 1250 }).where(eq(s.products.id, p.id));
    expect(await stockPosition(companyId, f)).toMatchObject([{ id: p.id, days: 200, sinceEntry: false, stockQty: "3.000" }]);
    expect(await stockTotals(companyId, f)).toMatchObject({ count: 1, valueCents: 3750 });
    expect(await stockTotals(other, f)).toMatchObject({ count: 0, valueCents: 0 });
  });

  it("não presume a data de giro quando falta a venda de origem", async () => {
    const [p] = await db.insert(s.products).values({ companyId, name: "Legado", stockQty: "2" }).returning();
    const ref = { companyId, productId: p.id };
    await db.insert(s.stockMovements).values([
      { ...ref, reason: "estoque_inicial", createdAt: initial, quantity: "3" },
      { ...ref, reason: "venda", createdAt: recent, quantity: "-1" },
    ]);
    expect(await stockPosition(companyId, { ...filter, q: "Legado" })).toHaveLength(0);
    expect(await stockPosition(companyId, { ...filter, q: "Legado", situacao: "desconhecido" })).toMatchObject([{ id: p.id }]);
  });

  it("considera crediário com nota rejeitada e consumo mais recente, ignora estornos", async () => {
    const [p,output] = await db.insert(s.products).values([
      { companyId, name: "Farinha", stockQty: "1.500", sellable: false }, { companyId, name: "Pão" },
    ]).returning();
    const [cash] = await db.insert(s.cashRegisters).values({ companyId, openingCents: 0 }).returning();
    const [sale] = await db.insert(s.sales).values({ companyId, cashRegisterId: cash.id, number: 1, subtotalCents: 500, totalCents: 500, creditCents: 500 }).returning();
    await db.insert(s.fiscalDocuments).values({ companyId, saleId: sale.id, kind: "nfce", status: "rejeitado", environment: "simulacao", totalCents: 500, series: "1", number: 1 });
    const [batch] = await db.insert(s.productions).values({
      companyId, number: 1, productId: output.id, quantity: "1", batches: "1", totalCostCents: 10, unitCostCents: 10,
    }).returning();
    const ref = { companyId, productId: p.id };
    await db.insert(s.stockMovements).values([
      { ...ref, reason: "estoque_inicial", createdAt: initial, quantity: "3" },
      { ...ref, reason: "venda", saleId: sale.id, createdAt: old, quantity: "-1" },
      { ...ref, reason: "producao", productionId: batch.id, createdAt: recent, quantity: "-0.500" },
    ]);
    const f = { ...filter, q: "Farinha", tipo: "insumo" as const };
    expect(await stockPosition(companyId, f)).toHaveLength(0);
    await db.update(s.productions).set({ canceledAt: recent }).where(eq(s.productions.id, batch.id));
    await db.insert(s.stockMovements).values({ ...ref, reason: "cancelamento_producao", productionId: batch.id, createdAt: recent, quantity: "0.500" });
    expect(await stockPosition(companyId, f)).toMatchObject([{ days: 90, sinceEntry: false }]);
    await db.update(s.sales).set({ status: "canceled", canceledAt: recent }).where(eq(s.sales.id, sale.id));
    await db.insert(s.stockMovements).values({ ...ref, reason: "cancelamento_venda", saleId: sale.id, createdAt: recent, quantity: "1" });
    expect(await stockPosition(companyId, f)).toMatchObject([{ days: 121, sinceEntry: true }]);
  });

  it("usa a primeira entrega parcial não cancelada e desempata páginas pelo id", async () => {
    const [canceled,partial] = await db.insert(s.purchases).values([
      { companyId, number: 1, status: "cancelado", orderDate: "2025-12-01" },
      { companyId, number: 2, status: "aberto", orderDate: "2026-01-01" },
    ]).returning();
    const items = await db.insert(s.products).values([1,2].map(() => ({ companyId, name: "Gêmeo", stockQty: "2" }))).returning();
    for (const { id: productId } of items) {
      await db.insert(s.stockMovements).values([
        { companyId, productId, reason: "compra", purchaseId: canceled.id, quantity: "1", createdAt: initial },
        { companyId, productId, reason: "compra", purchaseId: partial.id, quantity: "1", createdAt: old },
        { companyId, productId, reason: "ajuste", quantity: "1", createdAt: recent },
      ]);
    }
    const ids = items.map(i => i.id).sort();
    for (const offset of [0,1]) {
      expect(await stockPosition(companyId, { ...filter, q: "Gêmeo" }, { offset, limit: 1 })).toMatchObject([{ id: ids[offset], days: 90 }]);
    }
  });

  it("vira o dia em Brasília, inclusive em ano bissexto, com prazo e custo por empresa", async () => {
    const before = todayISO(new Date("2024-03-01T02:59:59.999Z"));
    const after = todayISO(new Date("2024-03-01T03:00:00.000Z"));
    expect([before, after]).toEqual(["2024-02-29", "2024-03-01"]);
    const rows = await db.insert(s.products).values([companyId, other].map((tenant, i) => ({
      companyId: tenant, name: "Virada", stockQty: "1", costCents: i ? 700 : 300,
    }))).returning();
    await db.insert(s.stockMovements).values(rows.map(p => ({
      companyId: p.companyId, productId: p.id, quantity: "1", reason: "estoque_inicial" as const,
      createdAt: new Date("2023-12-03T02:59:59.999Z"), // 02/12 em Brasília
    })));
    const summary = async (id: string, today: string, costs: boolean) => {
      const [company] = await db.select().from(s.companies).where(eq(s.companies.id, id));
      return stockTotals(id, { situacao: "parado", q: "Virada", today, idleDays: company.idleStockDays, costs });
    };
    expect(await summary(companyId, before, true)).toMatchObject({ count: 0, valueCents: 0 });
    expect(await summary(companyId, after, true)).toMatchObject({ count: 1, valueCents: 300 });
    expect(await summary(other, before, true)).toMatchObject({ count: 1, valueCents: 700 });
    expect(await summary(other, after, false)).toMatchObject({ count: 1, valueCents: 0 });
  });

  it("recalcula após estornar entrega parcial, produção fracionada e venda pelos serviços", async () => {
    const { createPurchase, receivePurchase, cancelPurchase } = await import("@/server/purchases");
    const { produce, cancelProduction } = await import("@/server/production");
    const { createSale, cancelSale } = await import("@/server/sales");
    const userId = randomUUID();
    const session = { companyId: other, userId, name: "Teste", role: "owner" as const, permissions: null, ver: 1 };
    await db.insert(s.users).values({ companyId: other, id: userId, name: "Teste", email: userId + "@example.test", passwordHash: "x", role: "owner" });
    await db.insert(s.cashRegisters).values({ companyId: other });
    const [input, output] = await db.insert(s.products).values([
      { companyId: other, name: "Fluxo farinha", unit: "KG", stockQty: "2", priceCents: 100 },
      { companyId: other, name: "Fluxo pão", recipeYield: "4" },
    ]).returning();
    await db.insert(s.recipeItems).values({ companyId: other, productId: output.id, ingredientId: input.id, quantity: "0.500" });
    await db.insert(s.stockMovements).values({
      companyId: other, productId: input.id, reason: "estoque_inicial", quantity: "2", createdAt: new Date("2020-01-01T12:00:00Z"),
    });
    const list = () => stockPosition(other, { situacao: "parado", q: "Fluxo", idleDays: 30 });
    const order = await createPurchase(session, {
      orderDate: "2025-01-01", freight: "0", discount: "0",
      items: [{ productId: input.id, quantity: "4", unitCost: "1,00" }],
    });
    const [item] = await db.select().from(s.purchaseItems).where(eq(s.purchaseItems.purchaseId, order.id));
    await receivePurchase(session, order.id, {
      receivedDate: "2025-01-02", payment: "nada", revision: "0", ["qty-" + item.id]: "1",
    }, { createPayables: false });
    expect(await list()).toMatchObject([{ id: input.id, stockQty: "3.000" }]);
    await cancelPurchase(session, order.id, "Fornecedor recolheu a entrega parcial");
    expect(await list()).toMatchObject([{ id: input.id, stockQty: "2.000" }]);
    const first = await produce(session, { productId: output.id, batches: "0,5" });
    const second = await produce(session, { productId: output.id, batches: "0,5" });
    await cancelProduction(session, second.id);
    expect(await list()).toHaveLength(0);
    await cancelProduction(session, first.id);
    expect(await list()).toMatchObject([{ id: input.id, stockQty: "2.000", sinceEntry: true }]);
    const sale = await createSale(session, {
      items: [{ id: input.id, kind: "product", quantity: "1", shownPriceCents: 100 }],
      payments: [{ method: "dinheiro", amountCents: 100 }],
    });
    expect(await list()).toHaveLength(0);
    await cancelSale(session, sale.id, "Cliente desistiu da compra");
    expect(await list()).toMatchObject([{ id: input.id, stockQty: "2.000", sinceEntry: true }]);
    expect(await stockPosition(companyId, { situacao: "parado", q: "Fluxo" })).toHaveLength(0);
  });
});
