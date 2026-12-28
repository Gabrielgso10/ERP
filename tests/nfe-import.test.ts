import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { decimalToCents, decimalToQuantity, parseSupplierNfe, purchaseExtras, suggestProduct, unitCostFor } from "@/lib/nfe-import";

const xml = readFileSync(new URL("./fixtures/nfe-fornecedor.xml", import.meta.url), "utf8");

describe("conversões sem float", () => {
  it("valores em centavos", () => {
    expect(decimalToCents("191.00")).toBe(19100);
    expect(decimalToCents("18.9900000000")).toBe(1899);
    expect(decimalToCents("0.005")).toBe(1);
    expect(decimalToCents("10")).toBe(1000);
    expect(decimalToCents("abc")).toBe(0);
  });
  it("quantidades com 3 casas", () => {
    expect(decimalToQuantity("2.0000")).toBe("2.000");
    expect(decimalToQuantity("0.0005")).toBe("0.001");
    expect(decimalToQuantity("12")).toBe("12.000");
    expect(decimalToQuantity("-1")).toBeNull();
  });
});

describe("XML da NF-e do fornecedor", () => {
  const r = parseSupplierNfe(xml);
  it("lê cabeçalho, emitente e destinatário", () => {
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.nfe.key).toBe("35261212345678000195550010000012341000012345");
    expect(r.nfe.number).toBe("1234");
    expect(r.nfe.series).toBe("1");
    expect(r.nfe.issueDate).toBe("2026-12-20");
    expect(r.nfe.supplier).toMatchObject({ document: "12345678000195", tradeName: "Distribuidora Fictícia", phone: "1133334444" });
    expect(r.nfe.buyerDocument).toBe("98765432000110");
  });
  it("lê itens, EAN e totais; o que sobra (IPI) vai para o frete", () => {
    if (!r.ok) return;
    expect(r.nfe.items).toHaveLength(2);
    expect(r.nfe.items[0]).toMatchObject({ supplierCode: "FAR-25", barcode: null, unit: "SC", quantity: "2.000", totalCents: 19100, ncm: "11010010" });
    expect(r.nfe.items[1]).toMatchObject({ barcode: "7891234567895", quantity: "10.000", totalCents: 18990, discountCents: 990 });
    expect(r.nfe.totalCents).toBe(40050);
    expect(r.nfe.otherCents).toBe(450);
    const extras = purchaseExtras(r.nfe);
    expect(extras).toEqual({ freightCents: 2950, discountCents: 990 });
    expect(r.nfe.productsCents + extras.freightCents - extras.discountCents).toBe(r.nfe.totalCents);
  });
  it("recusa arquivos que não são NF-e ou que trazem DOCTYPE", () => {
    expect(parseSupplierNfe("")).toMatchObject({ ok: false });
    expect(parseSupplierNfe("<a>oi</a>")).toMatchObject({ ok: false, error: expect.stringContaining("infNFe") });
    expect(parseSupplierNfe("isto não é xml <<<")).toMatchObject({ ok: false });
    expect(parseSupplierNfe('<!DOCTYPE x [<!ENTITY a "b">]><x>&a;</x>')).toMatchObject({ ok: false, error: expect.stringContaining("DOCTYPE") });
  });
  it("desconto que passa do resto vira desconto da compra", () => {
    expect(purchaseExtras({ freightCents: 0, otherCents: -300, discountCents: 100 })).toEqual({ freightCents: 0, discountCents: 400 });
  });
});

describe("sugestão de produto e custo", () => {
  const products = [
    { id: "a", name: "Farinha de trigo tipo 1 25kg", barcode: null },
    { id: "b", name: "Café da casa", barcode: "7891234567895" },
  ];
  it("acha por código de barras e depois por nome sem acentos", () => {
    expect(suggestProduct({ barcode: "7891234567895", description: "qualquer" }, products)?.id).toBe("b");
    expect(suggestProduct({ barcode: null, description: "FARINHA DE TRIGO TIPO 1 25KG" }, products)?.id).toBe("a");
    expect(suggestProduct({ barcode: null, description: "Açúcar" }, products)).toBeNull();
  });
  it("custo unitário na unidade do estoque (saco de 25 kg vira kg)", () => {
    expect(unitCostFor(19100, "50.000")).toBe(382);
    expect(unitCostFor(19100, "2.000")).toBe(9550);
  });
});

describe("limites da importação", () => {
  it("recusa valor corrompido, excedente e soma incompatível", () => {
    for (const amount of ["abc", "-1.00", "21474836.48", "190.99"]) {
      expect(parseSupplierNfe(xml.replace("191.00", amount)).ok).toBe(false);
    }
  });
  it("recusa mais de 300 linhas antes de montar a prévia", () => {
    const det = xml.match(/<det nItem="1">[\s\S]*?<\/det>/)![0];
    expect(parseSupplierNfe(xml.replace(det, det.repeat(300)))).toMatchObject({ ok: false, error: expect.stringContaining("300") });
  });
  it("recusa XML acima de 2 MB", () => {
    expect(parseSupplierNfe(xml + " ".repeat(2 * 1024 * 1024))).toMatchObject({ ok: false });
  });
});

describe("participação no total de produtos (I17b)", () => {
  const extra = '<det nItem="3"><prod><xProd>Caixa</xProd><qCom>1</qCom><vProd>42.00</vProd><indTot>0</indTot></prod></det>';
  it("exibe separadamente sem mudar os totais nem o rateio, inclusive sem ICMSTot", () => {
    for (const source of [xml, xml.replace(/<total>.*<\/total>/, "")]) {
      const original = parseSupplierNfe(source);
      const mixed = parseSupplierNfe(source.replace("</det>", "</det>" + extra));
      if (!original.ok || !mixed.ok) throw new Error("Falha na leitura");
      expect(mixed.nfe).toEqual({ ...original.nfe, excludedItems: [expect.objectContaining({ description: "Caixa", totalCents: 4200 })] });
    }
  });
  it("aceita indicador ausente em XML legado", () => {
    expect(parseSupplierNfe(xml.replaceAll("<indTot>1</indTot>", ""))).toEqual(parseSupplierNfe(xml));
  });
  it("recusa indicador inválido, nota só com itens excluídos e excesso de linhas", () => {
    expect(parseSupplierNfe(xml.replace("<indTot>1", "<indTot>2"))).toMatchObject({ ok: false, error: expect.stringContaining("indTot") });
    expect(parseSupplierNfe(xml.replaceAll("<indTot>1", "<indTot>0"))).toMatchObject({ ok: false, error: expect.stringContaining("indTot=0") });
    expect(parseSupplierNfe(xml.replace("<total>", extra.repeat(299) + "<total>"))).toMatchObject({ ok: false, error: expect.stringContaining("300") });
  });
});
