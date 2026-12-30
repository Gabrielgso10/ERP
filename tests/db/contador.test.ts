/** Arquivo mensal do contador: valores por atividade, com e sem nota, e o que entra no pacote. */
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { randomUUID } from "node:crypto";
import { cancelamentoGravado } from "../support/evento";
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

  // Chave com UF válida: o comprovante do cancelamento é conferido com o esquema.
  const key = (n: string) => "352612" + n.repeat(38);
  const AUT = "135260000000001";
  const events = new Map<string, ReturnType<typeof cancelamentoGravado>>();
  const event = (n: string) => events.get(n) ?? events.set(n, cancelamentoGravado(key(n), AUT)).get(n)!;

  type Item = { id?: string; kind: "product" | "service"; productId?: string; serviceId?: string; description: string; totalCents: number };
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

    await doc(a.id, { number: 1, totalCents: 10000, accessKey: "1".repeat(44), protocol: "135", xml: "<nfeProc>um</nfeProc>" });
    await doc(b.id, { number: 2, totalCents: 12278, status: "contingencia", accessKey: "2".repeat(44), xml: "<NFe>dois</NFe>" });
    await doc(b.id, { number: 1, kind: "nfse", environment: "homologacao", xml: "<NFSe>teste</NFSe>" });
    await doc(canceled.id, { number: 3, totalCents: 10000, accessKey: "3".repeat(44), xml: "<NFe>tres</NFe>" });
    await doc(canceled.id, { number: 4, status: "cancelado", accessKey: key("4"), xml: "<nfeProc>quatro</nfeProc>", protocol: AUT, cancelEvent: event("4") });
    await doc(canceled.id, { number: 5, status: "cancelado", accessKey: "5".repeat(44), xml: "<nfeProc>cinco</nfeProc>", cancelEvent: { xml: 1 } });
    // Emitidas em outubro, canceladas em novembro: só o evento entra no pacote de novembro.
    const october = await sale("2026-10-31T15:00:00Z", [{ ...p, totalCents: 10000 }], 10000);
    const late = { kind: "nfce" as const, status: "cancelado" as const, createdAt: new Date("2026-10-31T15:00:00Z"), canceledAt: new Date("2026-11-01T12:00:00Z") };
    await doc(october.id, { ...late, number: 6, accessKey: key("6"), xml: "<nfeProc>seis</nfeProc>", protocol: AUT, cancelEvent: event("6") });
    await doc(october.id, { ...late, number: 7, accessKey: "7".repeat(44), xml: "<nfeProc>sete</nfeProc>" });
    await doc(october.id, { ...late, number: 8, accessKey: key("8"), environment: "homologacao", protocol: AUT, cancelEvent: event("8") });
    await doc(october.id, { ...late, number: 9, accessKey: key("9"), canceledAt: new Date("2026-12-01T12:00:00Z"), protocol: AUT, cancelEvent: event("9") });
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
    // Serviço: 5000/18000 de 17001, pelo rateio usado na nota. A nota de homologação não vale como nota.
    expect(services).toEqual({ totalCents: 4723, withNoteCents: 0, withoutNoteCents: 4723 });
    expect(goods).toEqual({ totalCents: 25278, withNoteCents: 22278, withoutNoteCents: 3000 });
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
    expect(text).toMatch(/sem nota.*77,23/);
    expect(text).toMatch(/1 nota em contingência/);
    expect(text).toMatch(/1 venda cancelada .*nota.*autorizada/);
    expect(text).toMatch(/1 nota de teste/);
    expect(text).toMatch(/1 produto sem NCM/);
    expect(text).toMatch(/1 NFC-e está com o XML sem o protocolo da SEFAZ.*sem-protocolo/);
    expect(text).toMatch(/2 NFC-e de meses anteriores foram canceladas neste mês/);
    expect(text).toMatch(/2 NFC-e canceladas estão sem o XML do cancelamento/);
  });

  it("monta o pacote com a planilha e só os XMLs de notas de verdade", async () => {
    const data = await loadAccountantMonth(companyId, month, { receivables: true });
    const file = await buildAccountantFile(companyId, data);
    expect(file.name).toBe("contador-perfumaria-aroma-2026-11.zip");
    const files = readZip(file.body);
    expect([...files.keys()].sort()).toEqual([
      "faturamento-2026-11.xlsx",
      `xml/canceladas/${key("4")}.xml`,
      `xml/canceladas/${key("4")}-cancelamento.xml`,
      `xml/canceladas/${"5".repeat(44)}.xml`,
      `xml/canceladas/${key("6")}-cancelamento.xml`,
      `xml/contingencia/${"2".repeat(44)}.xml`,
      `xml/nfce/${"1".repeat(44)}.xml`,
      `xml/sem-protocolo/${"3".repeat(44)}.xml`,
    ].sort());
    expect(files.get(`xml/nfce/${"1".repeat(44)}.xml`)!.toString()).toBe("<nfeProc>um</nfeProc>");
    expect(files.get(`xml/canceladas/${key("4")}-cancelamento.xml`)!.toString()).toBe(event("4").xml);
    const book = readZip(files.get("faturamento-2026-11.xlsx")!);
    const sum = (sheet: string) => sheetRows(book, sheet).at(-1);
    expect(sum("Por dia")).toEqual(["Total", "3", "252.78", "47.23", "300.01"]);
    expect(sheetRows(book, "Vendas")).toHaveLength(5);
    const notes = sheetRows(book, "Notas fiscais");
    expect(notes).toHaveLength(8);
    expect(notes.filter((r) => r.some((c) => /Mês anterior, cancelada em 01\/11\/2026/.test(c)))).toHaveLength(2);
    expect(notes.filter((r) => r.includes("Falta o cancelamento"))).toHaveLength(2);
    expect(notes.find((r) => r.includes("Falta o cancelamento"))).toContain("5".repeat(44));
    expect(notes.filter((r) => r.includes("Falta o protocolo"))).toHaveLength(1);
    expect(notes.find((r) => r.includes("Falta o protocolo"))).toContain("3".repeat(44));
    expect(sheetRows(book, "Resumo").flat()).toContain("11.222.333/0001-81");
  });

  it("sem acesso ao Financeiro, o arquivo diz que faltam os recebimentos em vez de omitir", async () => {
    const data = await loadAccountantMonth(companyId, month, { receivables: false });
    expect(data.receivables).toBeNull();
    const book = readZip(readZip((await buildAccountantFile(companyId, data)).body).get("faturamento-2026-11.xlsx")!);
    expect(sheetRows(book, "Resumo").flat().join(" ")).toMatch(/sem acesso ao Financeiro/);
  });

  it("usa o mesmo rateio da nota, qualquer que seja a ordem dos itens, e o valor efetivo das notas já emitidas", async () => {
    const { loadFiscalSale } = await import("@/server/fiscal/emit");
    const { splitSaleTotals } = await import("@/lib/fiscal/venda");
    const tied = resolveMonth("2026-09", "2026-12-20")!;
    const lowId = () => randomUUID().replace(/^./, "0");
    const highId = () => randomUUID().replace(/^./, "f");
    const mixed = async (productFirst: boolean, prices: [number, number, number], total: number) =>
      sale("2026-09-10T15:00:00Z", [
        { id: productFirst ? lowId() : highId(), kind: "product", description: "P1", totalCents: prices[0] },
        { id: productFirst ? lowId() : highId(), kind: "product", description: "P2", totalCents: prices[1] },
        { id: productFirst ? highId() : lowId(), kind: "service", description: "S", totalCents: prices[2] },
      ], total);
    const sales = [];
    for (const first of [true, false]) {
      sales.push(await mixed(first, [10000, 3000, 5000], 17001));
      sales.push(await mixed(first, [1000, 1000, 1000], 2900));
      sales.push(await mixed(first, [500, 700, 1000], 2199));
    }
    // Nota antiga em que o centavo do desempate foi para o serviço: vale o que foi emitido.
    const old = await mixed(true, [1000, 1000, 1000], 2900);
    await doc(old.id, { number: 50, totalCents: 1934, xml: "<NFe/>" });
    await doc(old.id, { number: 50, kind: "nfse", totalCents: 966, xml: "<NFSe/>" });
    // Nota com valor que nenhum arredondamento explica: fica o da venda, com aviso.
    const wrong = await mixed(true, [1000, 1000, 1000], 3000);
    await doc(wrong.id, { number: 51, totalCents: 1500, xml: "<NFe/>" });

    const data = await loadAccountantMonth(companyId, tied, { receivables: true });
    const row = (id: string) => data.sales.find((x) => x.id === id)!;
    for (const x of sales) {
      const net = splitSaleTotals((await loadFiscalSale(companyId, x.id))!);
      expect([row(x.id).goodsCents, row(x.id).servicesCents]).toEqual([net.product.net, net.service.net]);
    }
    for (const i of [0, 1, 2]) expect(row(sales[i].id).goodsCents).toBe(row(sales[i + 3].id).goodsCents);
    expect([row(old.id).goodsCents, row(old.id).servicesCents]).toEqual([1934, 966]);
    expect([row(wrong.id).goodsCents, row(wrong.id).servicesCents]).toEqual([2000, 1000]);
    expect(data.warnings.join("\n")).toMatch(/1 venda tem nota com valor diferente/);
    const sum = (rows: { totalCents: number }[]) => rows.reduce((a, b) => a + b.totalCents, 0);
    expect(sum(data.products)).toBe(data.totals.goods.totalCents);
    expect(sum(data.services)).toBe(data.totals.services.totalCents);
    expect(data.totals.goods.totalCents + data.totals.services.totalCents).toBe(data.totals.totalCents);
  });

  it("mês sem nota sai como planilha direta, sem dado de outra empresa", async () => {
    const data = await loadAccountantMonth(emptyId, month, { receivables: true });
    expect(data.totals.totalCents).toBe(0);
    const file = await buildAccountantFile(emptyId, data);
    expect(file.name).toBe("contador-vazia-2026-11.xlsx");
    expect(sheetRows(readZip(file.body), "Vendas")).toHaveLength(1);
  });
  it("reconfere o evento na entrega e limita a evidência interna ao banco", async () => {
    const carregar = () => loadAccountantMonth(companyId, month, { receivables: true });
    const anterior = await carregar();
    const alvo = anterior.docs.find((x) => x.accessKey === key("4"))!;
    const caminho = `xml/canceladas/${key("4")}-cancelamento.xml`;
    const gravar = (cancelEvent: unknown) => db.update(schema.fiscalDocuments).set({ cancelEvent }).where(eq(schema.fiscalDocuments.id, alvo.id));
    const pacote = async (dados: typeof anterior) => readZip((await buildAccountantFile(companyId, dados)).body);
    expect((await pacote(anterior)).get(caminho)).toEqual(Buffer.from(event("4").xml));
    try {
      await gravar({ naoComprovado: { retido: true, evento: "EVENTO_INTERNO", retorno: "RETORNO_INTERNO" } });
      expect((await pacote(anterior)).has(caminho)).toBe(false);
      const atual = await carregar();
      expect(JSON.stringify(atual)).not.toMatch(/EVENTO_INTERNO|RETORNO_INTERNO|cancelEvent/);
      expect(atual.warnings.join(" ")).toContain("XML de cancelamento não comprovado");
      const arquivos = await pacote(atual);
      expect(arquivos.has(caminho)).toBe(false);
      const livro = readZip(arquivos.get("faturamento-2026-11.xlsx")!);
      const linha = sheetRows(livro, "Notas fiscais").find((r) => r.includes(key("4")));
      expect(linha).toContain("XML do cancelamento não comprovado");
      for (const parte of [...arquivos.values(), ...livro.values()]) expect(parte.toString()).not.toMatch(/EVENTO_INTERNO|RETORNO_INTERNO/);
    } finally {
      await gravar(event("4"));
    }
  });

});
