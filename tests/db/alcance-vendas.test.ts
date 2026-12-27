/** Quem não vê o faturamento só alcança as próprias vendas recentes, também nas ações sobre a nota. */
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { randomUUID } from "node:crypto";

vi.mock("server-only", () => ({}));

const hasDb = Boolean(process.env.DATABASE_URL);

describe.skipIf(!hasDb)("alcance das vendas", async () => {
  const { db, schema } = await import("@/db");
  const { eq } = await import("drizzle-orm");
  const { canReachSale, getSale, listSales, saleScope } = await import("@/server/sales");
  const companyId = randomUUID();
  const otherCompany = randomUUID();
  const ids: Record<string, string> = {};
  let docId = "";
  let me = "";

  beforeAll(async () => {
    await db.insert(schema.companies).values([
      { id: companyId, name: "Alcance A" },
      { id: otherCompany, name: "Alcance B" },
    ]);
    const user = async (name: string) =>
      (
        await db
          .insert(schema.users)
          .values({ companyId, name, email: `${name}-${randomUUID()}@exemplo.test`, passwordHash: "x", role: "staff" })
          .returning()
      )[0].id;
    me = await user("eu");
    const colleague = await user("colega");
    const [cash] = await db.insert(schema.cashRegisters).values({ companyId, openingCents: 0 }).returning();
    const sale = async (number: number, userId: string, createdAt: Date) =>
      (
        await db
          .insert(schema.sales)
          .values({ companyId, number, userId, cashRegisterId: cash.id, subtotalCents: 100, totalCents: 100, createdAt })
          .returning()
      )[0].id;
    ids.minha = await sale(1, me, new Date());
    ids.colega = await sale(2, colleague, new Date());
    ids.antiga = await sale(3, me, new Date(Date.now() - 25 * 3600_000));
    const [doc] = await db
      .insert(schema.fiscalDocuments)
      .values({ companyId, saleId: ids.colega, kind: "nfce", environment: "simulacao", status: "contingencia", series: "1", number: 1, totalCents: 100 })
      .returning();
    docId = doc.id;
  });

  afterAll(async () => {
    await db.delete(schema.fiscalDocuments).where(eq(schema.fiscalDocuments.companyId, companyId));
    await db.delete(schema.sales).where(eq(schema.sales.companyId, companyId));
    await db.delete(schema.cashRegisters).where(eq(schema.cashRegisters.companyId, companyId));
    for (const id of [companyId, otherCompany]) await db.delete(schema.companies).where(eq(schema.companies.id, id));
  });

  const who = (permissions: string[] | null, company = companyId) => ({ role: "staff" as const, permissions, userId: me, companyId: company });

  it("caixa vê só a própria venda recente", async () => {
    const scope = saleScope(who(["vender"]));
    expect((await listSales(companyId, { scope })).map((s) => s.id)).toEqual([ids.minha]);
    expect(await getSale(companyId, ids.minha, scope)).not.toBeNull();
    expect(await getSale(companyId, ids.colega, scope)).toBeNull();
    expect(await getSale(companyId, ids.antiga, scope)).toBeNull();
    expect(await canReachSale(who(["vender"]), { saleId: ids.minha })).toBe(true);
    expect(await canReachSale(who(["vender"]), { saleId: ids.colega })).toBe(false);
    expect(await canReachSale(who(["vender"]), { docId })).toBe(false);
  });

  it("com faturamento, ou usuário antigo sem lista, vê todas", async () => {
    for (const p of [["faturamento"], null]) {
      expect(await listSales(companyId, { scope: saleScope(who(p)) })).toHaveLength(3);
      expect(await canReachSale(who(p), { docId })).toBe(true);
    }
  });

  it("estoquista e outra empresa não alcançam nada", async () => {
    expect(await canReachSale(who(["estoque"]), { saleId: ids.minha })).toBe(false);
    expect(await canReachSale(who(null, otherCompany), { saleId: ids.minha })).toBe(false);
    expect(await canReachSale(who(null, otherCompany), { docId })).toBe(false);
  });
});
