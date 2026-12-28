/** Consultas do painel: aniversários filtrados no banco e itens mais vendidos com nomes buscados depois da soma. */
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { randomUUID } from "node:crypto";

vi.mock("server-only", () => ({}));

const hasDb = Boolean(process.env.DATABASE_URL);

describe.skipIf(!hasDb)("consultas do painel", async () => {
  const { db, schema } = await import("@/db");
  const { eq } = await import("drizzle-orm");
  const { customersWithBirthday } = await import("@/server/customer-history");
  const { upcomingBirthdays } = await import("@/lib/customers");
  const { revenueByItem } = await import("@/server/reports");
  const companyId = randomUUID();

  beforeAll(async () => {
    await db.insert(schema.companies).values({ id: companyId, name: "Painel" });
  });
  afterAll(async () => {
    await db.delete(schema.sales).where(eq(schema.sales.companyId, companyId));
    await db.delete(schema.cashRegisters).where(eq(schema.cashRegisters.companyId, companyId));
    await db.delete(schema.companies).where(eq(schema.companies.id, companyId));
  });

  it("acha os aniversários da virada do ano e os de 29 de fevereiro", async () => {
    const people = { Ana: "1990-12-30", Beto: "1985-01-02", Caio: "1990-06-15", Duda: "2000-02-29" };
    await db.insert(schema.customers).values(Object.entries(people).map(([name, birthDate]) => ({ companyId, name, birthDate })));
    const names = async (today: string, days: number) =>
      upcomingBirthdays(await customersWithBirthday(companyId, today, days), today, days).map((x) => x.row.name);
    expect(await names("2026-12-28", 7)).toEqual(["Ana", "Beto"]);
    expect(await names("2027-02-26", 7)).toEqual(["Duda"]);
    expect(await names("2028-02-29", 0)).toEqual(["Duda"]);
  });

  it("soma por cadastro, e pelo nome gravado quando o cadastro foi excluído", async () => {
    const [p] = await db.insert(schema.products).values({ companyId, name: "Nome atual", priceCents: 1000 }).returning();
    const [register] = await db.insert(schema.cashRegisters).values({ companyId, openingCents: 0 }).returning();
    const [sale] = await db
      .insert(schema.sales)
      .values({ companyId, cashRegisterId: register.id, number: 1, subtotalCents: 4000, discountCents: 400, totalCents: 3600, createdAt: new Date("2026-12-10T15:00:00Z") })
      .returning();
    const item = { companyId, saleId: sale.id, kind: "product" as const, unit: "UN", quantity: "1", unitPriceCents: 1000, totalCents: 1000 };
    await db.insert(schema.saleItems).values([
      { ...item, productId: p.id, description: "Nome antigo" },
      { ...item, productId: p.id, description: "Nome atual" },
      { ...item, description: "Excluído A" },
      { ...item, description: "Excluído B" },
    ]);
    const rows = await revenueByItem(companyId, "2026-12-01", "2026-12-31", "all", 5);
    expect(rows[0]).toEqual({ key: p.id, name: "Nome atual", quantity: 2, sales: 1, totalCents: 1800 });
    expect(rows.slice(1).map((r) => [r.key, r.name, r.totalCents]).sort()).toEqual([
      ["desc:Excluído A", "Excluído A", 900],
      ["desc:Excluído B", "Excluído B", 900],
    ]);
    expect(await revenueByItem(companyId, "2026-12-01", "2026-12-31", "all", 1)).toHaveLength(1);
  });
});
