/** Sangria não passa do dinheiro da gaveta; movimento errado pode ser desfeito e sai do esperado. */
import { afterAll, describe, expect, it, vi } from "vitest";
import { randomUUID } from "node:crypto";

vi.mock("server-only", () => ({}));

const hasDb = Boolean(process.env.DATABASE_URL);

describe.skipIf(!hasDb)("sangria e suprimento", async () => {
  const { db, schema } = await import("@/db");
  const { eq } = await import("drizzle-orm");
  const { registerCashMovement, cancelCashMovement, getCashSummary } = await import("@/server/cash");
  const companies: string[] = [];

  afterAll(async () => {
    for (const id of companies) {
      await db.delete(schema.cashMovements).where(eq(schema.cashMovements.companyId, id));
      await db.delete(schema.salePayments).where(eq(schema.salePayments.companyId, id));
      await db.delete(schema.sales).where(eq(schema.sales.companyId, id));
      await db.delete(schema.cashRegisters).where(eq(schema.cashRegisters.companyId, id));
      await db.delete(schema.companies).where(eq(schema.companies.id, id));
    }
  });

  // O roteiro do teste no Windows: abre com 100, vende 20 em dinheiro.
  async function setup() {
    const companyId = randomUUID();
    companies.push(companyId);
    await db.insert(schema.companies).values({ id: companyId, name: "Teste sangria" });
    const [cash] = await db.insert(schema.cashRegisters).values({ companyId, openingCents: 10000 }).returning();
    const [sale] = await db
      .insert(schema.sales)
      .values({ companyId, number: 1, cashRegisterId: cash.id, subtotalCents: 2000, totalCents: 2000 })
      .returning();
    await db.insert(schema.salePayments).values({ companyId, saleId: sale.id, method: "dinheiro", amountCents: 2000 });
    return { companyId, cashId: cash.id };
  }
  const mov = (companyId: string, type: "sangria" | "suprimento", amountCents: number) =>
    registerCashMovement({ companyId, userId: null, type, amountCents, notes: null });

  it("recusa sangria maior que o esperado e mantém o saldo", async () => {
    const { companyId, cashId } = await setup();
    expect(await mov(companyId, "sangria", 5000)).toEqual({ ok: true });
    expect(await mov(companyId, "suprimento", 1000)).toEqual({ ok: true });
    expect((await getCashSummary(companyId, cashId)).expectedCashCents).toBe(8000);
    const r = await mov(companyId, "sangria", 500000);
    expect(r.ok).toBe(false);
    expect(!r.ok && r.message).toContain("maior que o dinheiro esperado");
    expect(await mov(companyId, "sangria", 8000)).toEqual({ ok: true });
    expect((await getCashSummary(companyId, cashId)).expectedCashCents).toBe(0);
  });

  it("sangrias simultâneas não somam mais que a gaveta", async () => {
    const { companyId, cashId } = await setup();
    const results = await Promise.all([mov(companyId, "sangria", 8000), mov(companyId, "sangria", 8000)]);
    expect(results.filter((r) => r.ok)).toHaveLength(1);
    expect((await getCashSummary(companyId, cashId)).expectedCashCents).toBe(4000);
  });

  it("desfaz sangria digitada errado; funcionário só a própria; não desfaz duas vezes", async () => {
    const { companyId, cashId } = await setup();
    const [user] = await db
      .insert(schema.users)
      .values({ companyId, name: "Caixa", email: `caixa-${randomUUID()}@exemplo.test`, passwordHash: "x", role: "staff" })
      .returning();
    await registerCashMovement({ companyId, userId: user.id, type: "sangria", amountCents: 5000, notes: "errada" });
    const [m] = await db.select().from(schema.cashMovements).where(eq(schema.cashMovements.companyId, companyId));
    const other = await cancelCashMovement({ companyId, userId: randomUUID(), manager: false, movementId: m.id });
    expect(other.ok).toBe(false);
    expect(await cancelCashMovement({ companyId, userId: user.id, manager: false, movementId: m.id })).toEqual({ ok: true });
    expect((await getCashSummary(companyId, cashId)).expectedCashCents).toBe(12000);
    expect((await cancelCashMovement({ companyId, userId: null, manager: true, movementId: m.id })).ok).toBe(false);
    await db.update(schema.cashMovements).set({ userId: null }).where(eq(schema.cashMovements.companyId, companyId));
    await db.delete(schema.users).where(eq(schema.users.id, user.id));
  });

  it("não desfaz suprimento que deixaria a gaveta negativa nem movimento de outra empresa", async () => {
    const { companyId } = await setup();
    await mov(companyId, "suprimento", 3000);
    await mov(companyId, "sangria", 15000);
    const rows = await db.select().from(schema.cashMovements).where(eq(schema.cashMovements.companyId, companyId));
    const s = rows.find((x) => x.type === "suprimento")!;
    const neg = await cancelCashMovement({ companyId, userId: null, manager: true, movementId: s.id });
    expect(neg.ok).toBe(false);
    const other = await setup();
    expect((await cancelCashMovement({ companyId: other.companyId, userId: null, manager: true, movementId: s.id })).ok).toBe(false);
  });
});

describe.skipIf(!hasDb)("cancelar venda depois da sangria", async () => {
  const { db, schema } = await import("@/db");
  const { eq } = await import("drizzle-orm");
  const { registerCashMovement, getCashSummary } = await import("@/server/cash");
  const { cancelSale } = await import("@/server/sales");
  const ids: string[] = [];

  afterAll(async () => {
    for (const id of ids) {
      await db.delete(schema.cashMovements).where(eq(schema.cashMovements.companyId, id));
      await db.delete(schema.salePayments).where(eq(schema.salePayments.companyId, id));
      await db.delete(schema.sales).where(eq(schema.sales.companyId, id));
      await db.delete(schema.cashRegisters).where(eq(schema.cashRegisters.companyId, id));
      await db.delete(schema.companies).where(eq(schema.companies.id, id));
    }
  });

  // Reteste no Windows: gaveta 10, venda 7 em dinheiro, sangria 17, cancelar a venda.
  it("recusa o cancelamento que deixaria a gaveta negativa e aceita depois do suprimento", async () => {
    const companyId = randomUUID();
    ids.push(companyId);
    await db.insert(schema.companies).values({ id: companyId, name: "Teste cancelamento" });
    const [cash] = await db.insert(schema.cashRegisters).values({ companyId, openingCents: 1000 }).returning();
    const [sale] = await db
      .insert(schema.sales)
      .values({ companyId, number: 1, cashRegisterId: cash.id, subtotalCents: 700, totalCents: 700 })
      .returning();
    await db.insert(schema.salePayments).values({ companyId, saleId: sale.id, method: "dinheiro", amountCents: 700 });
    expect(await registerCashMovement({ companyId, userId: null, type: "sangria", amountCents: 1700, notes: null })).toEqual({ ok: true });
    const session = { companyId, userId: null as unknown as string, role: "owner" as const, permissions: null, name: "Teste", ver: 1 };

    await expect(cancelSale(session, sale.id, "teste")).rejects.toThrow(/Faltam R\$\s7,00 na gaveta/);
    // Quem não vê o faturamento recebe a recusa sem nenhum valor.
    const blind = { ...session, role: "staff" as const, permissions: ["vender", "cancelar_vendas"] };
    const refusal = await cancelSale(blind, sale.id, "teste").catch((e: Error) => e.message);
    expect(refusal).toMatch(/Não há dinheiro suficiente/);
    expect(refusal).not.toMatch(/\d/);
    const [still] = await db.select({ status: schema.sales.status }).from(schema.sales).where(eq(schema.sales.id, sale.id));
    expect(still.status).toBe("completed");
    expect((await getCashSummary(companyId, cash.id)).expectedCashCents).toBe(0);

    await registerCashMovement({ companyId, userId: null, type: "suprimento", amountCents: 700, notes: null });
    await cancelSale(session, sale.id, "teste");
    expect((await getCashSummary(companyId, cash.id)).expectedCashCents).toBe(0);
  });

  it("com saldo negativo antigo, cancelar venda no Pix continua permitido", async () => {
    const companyId = randomUUID();
    ids.push(companyId);
    await db.insert(schema.companies).values({ id: companyId, name: "Teste legado" });
    const [cash] = await db.insert(schema.cashRegisters).values({ companyId, openingCents: 0 }).returning();
    // Gaveta já negativa por dados de antes da trava (sangria gravada direto).
    await db.insert(schema.cashMovements).values({ companyId, cashRegisterId: cash.id, type: "sangria", amountCents: 500 });
    const [pix] = await db
      .insert(schema.sales)
      .values({ companyId, number: 1, cashRegisterId: cash.id, subtotalCents: 900, totalCents: 900 })
      .returning();
    await db.insert(schema.salePayments).values({ companyId, saleId: pix.id, method: "pix", amountCents: 900 });
    const [dinheiro] = await db
      .insert(schema.sales)
      .values({ companyId, number: 2, cashRegisterId: cash.id, subtotalCents: 300, totalCents: 300 })
      .returning();
    await db.insert(schema.salePayments).values({ companyId, saleId: dinheiro.id, method: "dinheiro", amountCents: 300 });
    const session = { companyId, userId: null as unknown as string, role: "owner" as const, permissions: null, name: "Teste", ver: 1 };

    await cancelSale(session, pix.id, "teste");
    expect((await getCashSummary(companyId, cash.id)).expectedCashCents).toBe(-200);
    // Em dinheiro, piora o saldo: continua bloqueado.
    await expect(cancelSale(session, dinheiro.id, "teste")).rejects.toThrow(/Faltam R\$\s5,00/);
  });
});
