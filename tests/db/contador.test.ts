/** Arquivo mensal do contador: valores por atividade, com e sem nota, e o que entra no pacote. */
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { randomUUID } from "node:crypto";
import { readZip, sheetRows } from "../support/zip";

vi.mock("server-only", () => ({}));

const hasDb = Boolean(process.env.DATABASE_URL);

describe.skipIf(!hasDb)("arquivo do contador", async () => {
  const { db, schema } = await import("@/db");
  const { eq } = await import("drizzle-orm");
  const { loadAccountantMonth, buildAccountantFile } = await import("@/server/accountant");
  const { resolveMonth } = await import("@/lib/accountant");
  const { revenueSummary } = await import("@/server/reports");
  const companyId = randomUUID();
  const emptyId = randomUUID();
  const month = resolveMonth("2026-11", "2026-12-20")!;
  let registerId = "";
  let number = 0;

  type Item = { kind: "product" | "service"; productId?: string; serviceId?: string; description: string; totalCents: number };
  async function sale(createdAt: string, items: Item[], totalCents: number, extra: Partial<typeof schema.sales.$inferInsert> = {}) {
    const subtotalCents = items.reduce((a, i) => a + i.totalCents, 0);
    const [s] = await db
      .insert(schema.sales)
      .values({ companyId, cashRegisterId: registerId, number: ++number, subtotalCents, discountCents: subtotalCents - totalCents, totalCents, createdAt: new Date(createdAt), ...extra })
      .returning();
    await db.insert(schema.saleItems).values(items.map((i) => ({ ...i, companyId, saleId: s.id, quantity: "1", unitPriceCents: i.totalCents })));
    await db.insert(schema.salePayments).values({ companyId, saleId: s.id, method: "dinheiro", amountCents: totalCents + (extra.changeCents ?? 0) });
    return s;
  }
  const doc = (saleId: string, values: Partial<typeof schema.fiscalDocuments.$inferInsert> & { number: number }) =>
    db.insert(schema.fiscalDocuments).values({
      companyId, saleId, kind: "nfce", environment: "producao", status: "autorizado", series: "1", totalCents: 1000,
      createdAt: new Date("2026-11-10T15:00:00Z"), ...values,
    });

  beforeAll(async () => {
    await db.insert(schema.companies).values([
      { id: companyId, name: "Perfumaria Aroma", cnpj: "11222333000181" },
      { id: emptyId, name: "Vazia" },
    ]);
    const [register] = await db.insert(schema.cashRegisters).values({ companyId, openingCents: 0 }).returning();
    registerId = register.id;
    const [perfume, creme] = await db
      .insert(schema.products)
      .values([
        { companyId, name: "Perfume", priceCents: 10000, ncm: "33030010", cfop: "5405", csosn: "500" },
        { companyId, name: "Creme", priceCents: 3000 },
      ])
      .returning();
    const [maquiagem] = await db.insert(schema.services).values({ companyId, name: "Maquiagem", priceCents: 5000, serviceCode: "060201" }).returning();
    await db.insert(schema.fiscalSettings).values({ companyId, defaultCfop: "5102", defaultCsosn: "102" });

    const p = { kind: "product" as const, productId: perfume.id, description: "Perfume" };
    const c = { kind: "product" as const, productId: creme.id, description: "Creme" };
    const m = { kind: "service" as const, serviceId: maquiagem.id, description: "Maquiagem" };
    // Virada do mês em Brasília: a primeira ainda é 31/10, a segunda já é 01/11.
    await sale("2026-11-01T02:59:59Z", [{ ...p, totalCents: 7777 }], 7777);
    const a = await sale("2026-11-01T03:00:00Z", [{ ...p, totalCents: 10000 }], 10000, { changeCents: 500 });
    const b = await sale("2026-11-10T15:00:00Z", [{ ...p, totalCents: 10000 }, { ...c, totalCents: 3000 }, { ...m, totalCents: 5000 }], 17001);
    await sale("2026-12-01T02:59:59Z", [{ ...c, totalCents: 3000 }], 3000);
    const canceled = await sale("2026-11-12T15:00:00Z", [{ ...p, totalCents: 10000 }], 10000, { status: "canceled", canceledAt: new Date("2026-11-12T16:00:00Z"), cancelReason: "Engano" });

    await doc(a.id, { number: 1, accessKey: "1".repeat(44), protocol: "135", xml: "<NFe>um</NFe>" });
    await doc(b.id, { number: 2, status: "contingencia", accessKey: "2".repeat(44), xml: "<NFe>dois</NFe>" });
    await doc(b.id, { number: 1, kind: "nfse", environment: "homologacao", xml: "<NFSe>teste</NFSe>" });
    await doc(canceled.id, { number: 3, accessKey: "3".repeat(44), xml: "<NFe>tres</NFe>" });
    await doc(canceled.id, { number: 4, status: "cancelado", accessKey: "4".repeat(44), xml: "<NFe>quatro</NFe>" });
    await db.insert(schema.financeEntries).values([
      { companyId, type: "receber", description: "Parcela 1", category: "Venda a prazo (fiado)", amountCents: 4000, dueDate: "2026-11-05", paidDate: "2026-11-06", paidAmountCents: 4100 },
      { companyId, type: "receber", description: "Aberta", amountCents: 9999, dueDate: "2026-11-05" },
      { companyId, type: "pagar", description: "Aluguel", amountCents: 8888, dueDate: "2026-11-05", paidDate: "2026-11-05" },
    ]);
  });
  afterAll(async () => {
    await db.delete(schema.fiscalDocuments).where(eq(schema.fiscalDocuments.companyId, companyId));
    await db.delete(schema.sales).where(eq(schema.sales.companyId, companyId));
    await db.delete(schema.cashRegisters).where(eq(schema.cashRegisters.companyId, companyId));
    for (const id of [companyId, emptyId]) await db.delete(schema.companies).where(eq(schema.companies.id, id));
  });

  it("fecha com o relatório de faturamento e separa mercadoria, serviço e nota", async () => {
    const data = await loadAccountantMonth(companyId, month, { receivables: true });
    const report = await revenueSummary(companyId, month.from, month.to);
    expect(data.totals).toMatchObject({ count: 3, totalCents: 30001, discountCents: 999 });
    expect(data.totals.totalCents).toBe(report.totalCents);
    const { goods, services } = data.totals;
    expect(goods.totalCents + services.totalCents).toBe(30001);
    // Serviço: 5000/18000 de 17001, com o meio centavo na mercadoria. A nota de homologação não vale como nota.
    expect(services).toEqual({ totalCents: 4722, withNoteCents: 0, withoutNoteCents: 4722 });
    expect(goods).toEqual({ totalCents: 25279, withNoteCents: 22279, withoutNoteCents: 3000 });
    expect(data.days.map((d) => [d.date, d.totalCents])).toEqual([["2026-11-01", 10000], ["2026-11-10", 17001], ["2026-11-30", 3000]]);
    expect(data.products.reduce((sum, x) => sum + x.totalCents, 0)).toBe(goods.totalCents);
    expect(data.products.map((x) => [x.name, x.ncm, x.cfop, x.csosn])).toEqual([
      ["Perfume", "33030010", "5405", "500"],
      ["Creme", "", "5102", "102"],
    ]);
    expect(data.payments).toEqual([{ method: "dinheiro", sales: 3, totalCents: 30001 }]);
    expect(data.canceled).toHaveLength(1);
    expect(data.receivables).toEqual([{ category: "Venda a prazo (fiado)", totalCents: 4100 }]);
  });

  it("avisa o que conferir antes de mandar", async () => {
    const text = (await loadAccountantMonth(companyId, month, { receivables: true })).warnings.join("\n");
    expect(text).toMatch(/sem nota.*77,22/);
    expect(text).toMatch(/1 nota em contingência/);
    expect(text).toMatch(/1 venda cancelada .*nota.*autorizada/);
    expect(text).toMatch(/1 nota de teste/);
    expect(text).toMatch(/1 produto sem NCM/);
  });

  it("monta o pacote com a planilha e só os XMLs de notas de verdade", async () => {
    const data = await loadAccountantMonth(companyId, month, { receivables: true });
    const file = await buildAccountantFile(companyId, data);
    expect(file.name).toBe("contador-perfumaria-aroma-2026-11.zip");
    const files = readZip(file.body);
    expect([...files.keys()].sort()).toEqual([
      "faturamento-2026-11.xlsx",
      `xml/canceladas/${"4".repeat(44)}.xml`,
      `xml/contingencia/${"2".repeat(44)}.xml`,
      `xml/nfce/${"1".repeat(44)}.xml`,
      `xml/nfce/${"3".repeat(44)}.xml`,
    ].sort());
    expect(files.get(`xml/nfce/${"1".repeat(44)}.xml`)!.toString()).toBe("<NFe>um</NFe>");
    const book = readZip(files.get("faturamento-2026-11.xlsx")!);
    const sum = (sheet: string) => sheetRows(book, sheet).at(-1);
    expect(sum("Por dia")).toEqual(["Total", "3", "252.79", "47.22", "300.01"]);
    expect(sheetRows(book, "Vendas")).toHaveLength(5);
    expect(sheetRows(book, "Notas fiscais")).toHaveLength(5);
    expect(sheetRows(book, "Resumo").flat()).toContain("11.222.333/0001-81");
  });

  it("sem acesso ao Financeiro, o arquivo diz que faltam os recebimentos em vez de omitir", async () => {
    const data = await loadAccountantMonth(companyId, month, { receivables: false });
    expect(data.receivables).toBeNull();
    const book = readZip(readZip((await buildAccountantFile(companyId, data)).body).get("faturamento-2026-11.xlsx")!);
    expect(sheetRows(book, "Resumo").flat().join(" ")).toMatch(/sem acesso ao Financeiro/);
  });

  it("mês sem nota sai como planilha direta, sem dado de outra empresa", async () => {
    const data = await loadAccountantMonth(emptyId, month, { receivables: true });
    expect(data.totals.totalCents).toBe(0);
    const file = await buildAccountantFile(emptyId, data);
    expect(file.name).toBe("contador-vazia-2026-11.xlsx");
    expect(sheetRows(readZip(file.body), "Vendas")).toHaveLength(1);
  });
});
