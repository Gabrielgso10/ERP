import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

describe.skipIf(!process.env.DATABASE_URL)("comissão no fechamento", async () => {
  const { db, schema: t } = await import("@/db");
  const { eq, inArray, sql } = await import("drizzle-orm");
  const { createSale, cancelSale } = await import("@/server/sales");
  const { buildReport } = await import("@/server/report-tables");
  const companyId = randomUUID(), other = randomUUID(), professionalId = randomUUID(), outsider = randomUUID();
  const service = randomUUID(), product = randomUUID();
  const session = { companyId, userId: null as unknown as string, role: "owner" as const, permissions: null, name: "Teste", ver: 1 };
  const input = {
    professionalId,
    items: [{ kind: "service" as const, id: service, quantity: 1, shownPriceCents: 100 }, { kind: "product" as const, id: product, quantity: 1, shownPriceCents: 100 }],
    discountCents: 1, payments: [{ method: "pix" as const, amountCents: 199 }],
  };
  const report = (id = companyId) => buildReport(id, "profissional", "2000-01-01", "2099-12-31");
  const rates = (commissionBps: number) => db.update(t.professionals).set({ commissionBps }).where(eq(t.professionals.id, professionalId));

  beforeAll(async () => {
    await db.insert(t.companies).values([{ id: companyId, name: "A" }, { id: other, name: "B" }]);
    await db.insert(t.cashRegisters).values({ companyId });
    await db.insert(t.professionals).values([{ companyId, id: professionalId, name: "Teste", productCommissionBps: 1000 },
      { companyId: other, id: outsider, name: "Teste" }]);
    await db.insert(t.products).values({ companyId, id: product, name: "Produto", priceCents: 100 });
    await db.insert(t.services).values({ companyId, id: service, name: "Serviço", priceCents: 100 });
  });
  afterAll(async () => {
    for (const table of [t.appointments, t.stockMovements, t.sales, t.cashRegisters]) {
      await db.delete(table).where(eq(table.companyId, companyId));
    }
    await db.delete(t.companies).where(inArray(t.companies.id, [companyId, other]));
  });

  it("lê a taxa após edição concorrente e mantém o histórico depois de outra edição", async () => {
    let pending!: ReturnType<typeof createSale>;
    await db.transaction(async (tx) => {
      await tx.update(t.professionals).set({ commissionBps: 5000 }).where(eq(t.professionals.id, professionalId));
      pending = createSale(session, input);
      // Só libera o UPDATE quando o PostgreSQL comprovar a espera da venda.
      await vi.waitFor(async () => {
        const result = await tx.execute(sql`select 1 from pg_locks where not granted and pg_backend_pid() = any(pg_blocking_pids(pid))`);
        expect(result.rows.length).toBeGreaterThan(0);
      }, { timeout: 5000 });
    });
    const sale = await pending;
    await rates(0);
    const rows = await db.select().from(t.saleItems).where(eq(t.saleItems.saleId, sale.id));
    expect(rows).toEqual(expect.arrayContaining([
      expect.objectContaining({ kind: "service", commissionBps: 5000, commissionCents: 50 }),
      expect.objectContaining({ kind: "product", commissionBps: 1000, commissionCents: 10 }),
    ]));
    expect((await report()).commissions).toEqual({ recorded: 60, estimated: 0 });
    expect((await report(other)).rows).toEqual([]);
    await expect(createSale(session, { ...input, professionalId: outsider })).rejects.toThrow(/Profissional/);
    await cancelSale(session, sale.id, "Teste de cancelamento");
  });

  it("agenda, taxa zero, legado separado e cancelamento com caixa aberto de outro dia", async () => {
    await rates(0);
    const [appt] = await db.insert(t.appointments).values({ companyId, professionalId, customerName: "Cliente",
      startsAt: new Date(), endsAt: new Date(Date.now() + 60000) }).returning();
    const sale = await createSale(session, { ...input, professionalId: null, appointmentId: appt.id });
    const old = await createSale(session, input);
    await db.update(t.saleItems).set({ commissionBps: null, commissionCents: null }).where(eq(t.saleItems.saleId, old.id));
    await rates(10000);
    const result = await report();
    expect(result.commissions).toEqual({ recorded: 10, estimated: 109 });
    expect(result.rows).toHaveLength(2);
    expect(result.ranking).toEqual([{ label: "Teste", value: 398 }]);
    const yesterday = new Date(Date.now() - 86400000);
    await db.update(t.cashRegisters).set({ openedAt: yesterday }).where(eq(t.cashRegisters.companyId, companyId));
    await db.update(t.sales).set({ createdAt: yesterday }).where(eq(t.sales.id, sale.id));
    await cancelSale(session, sale.id, "Caixa aberto desde ontem");
    expect((await report()).commissions).toEqual({ recorded: 0, estimated: 109 });
  });
});
