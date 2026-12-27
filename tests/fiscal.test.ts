import { describe, expect, it } from "vitest";
import { chaveDeAcesso, classificarFalhaEnvio, contingencyRejection, dataHoraBrasilia, erroDeComunicacao, resultadoReenvio, montarDps, montarNfce, paraContingenciaOffline, ratearDesconto, validarJustificativa } from "@/lib/fiscal/emissor";
import {
  allocatePayments,
  fiscalProblems,
  formatAccessKey,
  itemsMissingNcm,
  qrCodeFromXml,
  saleToNfce,
  saleToNfse,
  splitSaleTotals,
  type FiscalConfig,
  type FiscalSale,
} from "@/lib/fiscal/venda";
import { fiscalSettingsSchema } from "@/lib/fiscal/settings-schema";

const CONFIG: FiscalConfig = {
  environment: "homologacao",
  legalName: "PADARIA TESTE LTDA",
  tradeName: "Pão Quente",
  cnpj: "11222333000181",
  stateRegistration: "123456789012",
  municipalRegistration: "998877",
  crt: 1,
  simplesOption: 3,
  cityIbge: "3550308",
  street: "Rua A",
  number: "10",
  complement: null,
  district: "Centro",
  city: "São Paulo",
  state: "SP",
  zipCode: "01001000",
  phone: null,
  defaultCfop: "5102",
  defaultCsosn: "102",
  defaultNcm: "19052090",
  defaultServiceCode: "060101",
  cscId: 1,
  hasCsc: true,
  hasCertificate: true,
  certValidTo: new Date("2030-01-01"),
};

const SALE: FiscalSale = {
  id: "00000000-0000-0000-0000-000000000001",
  number: 12,
  createdAt: new Date("2026-12-20T13:00:00Z"),
  discountCents: 300,
  totalCents: 6700,
  changeCents: 300,
  customer: { name: "Ana", document: "52998224725", email: "ana@x.com" },
  payments: [
    { method: "pix", amountCents: 4000 },
    { method: "dinheiro", amountCents: 3000 },
  ],
  items: [
    { kind: "product", code: "PAO", description: "Pão francês", unit: "KG", quantity: "0.500", unitPriceCents: 2000, totalCents: 1000, ncm: "19052090" },
    { kind: "product", code: "CAF", description: "Café", unit: "UN", quantity: "2.000", unitPriceCents: 500, totalCents: 1000, ncm: null },
    { kind: "service", code: "CORTE", description: "Corte", unit: "UN", quantity: "1.000", unitPriceCents: 5000, totalCents: 5000, serviceCode: null },
  ],
};

describe("utilitários do emissor (portados do protótipo)", () => {
  it("data/hora no horário de Brasília", () => {
    expect(dataHoraBrasilia(new Date("2026-12-17T02:30:15.123Z"))).toBe("2026-12-16T23:30:15-03:00");
  });
  it("rateia desconto sem perder centavo", () => {
    expect(ratearDesconto([945, 1000, 1], 100).reduce((s, v) => s + v, 0)).toBe(100);
    expect(ratearDesconto([500, 500], 0)).toEqual([0, 0]);
  });
  it("justificativa de cancelamento com 15 a 255 caracteres", () => {
    expect(() => validarJustificativa("curta")).toThrow();
    expect(validarJustificativa("  cliente desistiu da compra  ")).toBe("cliente desistiu da compra");
  });
});

describe("divisão da venda mista", () => {
  it("desconto rateado entre produtos e serviços sem perder centavo", () => {
    const t = splitSaleTotals(SALE);
    expect(t.product.discount + t.service.discount).toBe(300);
    expect(t.product.net + t.service.net).toBe(6700);
    expect(t.product.gross).toBe(2000);
  });
  it("pagamentos divididos por forma, sem troco, batendo com cada parte", () => {
    const t = splitSaleTotals(SALE);
    const [prod, serv] = allocatePayments(SALE.payments, SALE.changeCents, [t.product.net, t.service.net]);
    const sum = (x: { amountCents: number }[]) => x.reduce((s, p) => s + p.amountCents, 0);
    expect(sum(prod)).toBe(t.product.net);
    expect(sum(serv)).toBe(t.service.net);
    // dinheiro líquido = 3000 - 300 de troco
    const cash = [...prod, ...serv].filter((p) => p.method === "dinheiro").reduce((s, p) => s + p.amountCents, 0);
    expect(cash).toBe(2700);
  });
});

describe("venda -> NFC-e", () => {
  it("só os produtos, com NCM padrão, CPF do consumidor e totais certos", () => {
    const venda = saleToNfce(SALE, CONFIG)!;
    expect(venda.itens).toHaveLength(2);
    expect(venda.itens[1].ncm).toBe("19052090");
    expect(venda.cpfConsumidor).toBe("52998224725");
    const n = montarNfce(venda, {
      emitente: venda.emitente,
      ambiente: "homologacao",
      serie: "1",
      numero: 5,
      codigoNumerico: "12345678",
      dataEmissao: new Date("2026-12-20T13:00:00Z"),
    });
    const inf = n.NFe[0].infNFe;
    expect(inf.ide.tpAmb).toBe(2);
    expect(inf.det[0].prod.xProd).toContain("HOMOLOGACAO");
    expect(inf.emit.CNPJCPF).toBe("11222333000181");
    expect(inf.dest.CPF).toBe("52998224725");
    const vNF = Number(inf.total.ICMSTot.vNF);
    const pago = inf.pag.detPag.reduce((s: number, p: { vPag: string }) => s + Number(p.vPag), 0);
    expect(pago.toFixed(2)).toBe(vNF.toFixed(2));
    expect(inf.pag.vTroco).toBeUndefined();
  });
  it("venda só de produtos manda o troco", () => {
    const onlyProducts: FiscalSale = {
      ...SALE,
      discountCents: 0,
      totalCents: 2000,
      changeCents: 500,
      items: SALE.items.filter((i) => i.kind === "product"),
      payments: [{ method: "dinheiro", amountCents: 2500 }],
    };
    const venda = saleToNfce(onlyProducts, CONFIG)!;
    const n = montarNfce(venda, { emitente: venda.emitente, ambiente: "producao", serie: "1", numero: 1, codigoNumerico: "1", dataEmissao: new Date() });
    expect(n.NFe[0].infNFe.pag.vTroco).toBe("5.00");
  });
  it("sem produtos não tem NFC-e; avisa produto sem NCM", () => {
    expect(saleToNfce({ ...SALE, items: [SALE.items[2]] }, CONFIG)).toBeNull();
    expect(itemsMissingNcm(SALE, { ...CONFIG, defaultNcm: null })).toEqual(["Café"]);
  });
});

describe("venda -> NFS-e", () => {
  it("só os serviços, com tomador e código padrão", () => {
    const s = saleToNfse(SALE, CONFIG)!;
    expect(s.codigoTributacaoNacional).toBe("060101");
    expect(s.tomador?.cpf).toBe("52998224725");
    expect(s.valorCentavos).toBe(splitSaleTotals(SALE).service.net);
    const dps = montarDps(s, { emitente: s.emitente, ambiente: "homologacao", serie: "1", numero: 3, dataEmissao: new Date("2026-12-20T13:00:00Z") });
    expect(dps.DPS.infDps.valores.vServPrest.vServ).toMatch(/^\d+\.\d{2}$/);
    expect(dps.DPS.infDps.prest.CNPJ).toBe("11222333000181");
  });
  it("serviços com códigos diferentes não viram uma DPS só", () => {
    const mixed: FiscalSale = {
      ...SALE,
      items: [
        { ...SALE.items[2], serviceCode: "060101" },
        { ...SALE.items[2], serviceCode: "060201" },
      ],
    };
    expect(() => saleToNfse(mixed, CONFIG)).toThrow(/códigos/);
  });
});

describe("cadastro fiscal", () => {
  it("homologação exige certificado e CSC; simulação não", () => {
    const noCert = { ...CONFIG, hasCertificate: false, hasCsc: false };
    expect(fiscalProblems(noCert, "nfce").join()).toMatch(/certificado/);
    expect(fiscalProblems(noCert, "nfce").join()).toMatch(/CSC/);
    expect(fiscalProblems({ ...noCert, environment: "simulacao" }, "nfce")).toEqual([]);
  });
  it("certificado vencido e CNPJ inválido aparecem", () => {
    const p = fiscalProblems({ ...CONFIG, cnpj: "11111111111111", certValidTo: new Date("2020-01-01") }, "nfse");
    expect(p.join()).toMatch(/CNPJ/);
    expect(p.join()).toMatch(/venceu/);
  });
  it("regime normal ainda não é suportado na NFC-e", () => {
    expect(fiscalProblems({ ...CONFIG, crt: 3 }, "nfce").join()).toMatch(/regime/);
  });
  it("valida o formulário", () => {
    const ok = fiscalSettingsSchema.safeParse({
      environment: "homologacao",
      crt: "1",
      simplesOption: "3",
      cnpj: "11.222.333/0001-81",
      cityIbge: "3550308",
      zipCode: "01001-000",
      nfceSeries: "1",
      dpsSeries: "1",
      defaultCfop: "5102",
      defaultCsosn: "102",
      nfceEnabled: "on",
    });
    expect(ok.success).toBe(true);
    if (ok.success) {
      expect(ok.data.cnpj).toBe("11222333000181");
      expect(ok.data.zipCode).toBe("01001000");
      expect(ok.data.nfceEnabled).toBe(true);
    }
    const bad = fiscalSettingsSchema.safeParse({ environment: "x", crt: "3", simplesOption: "3", cnpj: "123" });
    expect(bad.success).toBe(false);
  });
});

describe("DANFE", () => {
  it("lê o QR Code do XML e formata a chave", () => {
    expect(qrCodeFromXml("<infNFeSupl><qrCode><![CDATA[https://x.gov.br/?p=1|2]]></qrCode></infNFeSupl>")).toBe(
      "https://x.gov.br/?p=1|2",
    );
    expect(qrCodeFromXml(null)).toBeNull();
    expect(formatAccessKey("35261211222333000181650010000000051123456789")).toMatch(/^3526 1211 /);
  });
});

describe("contingência off-line da NFC-e", () => {
  const venda = saleToNfce(SALE, CONFIG)!;
  const normal = montarNfce(venda, {
    emitente: venda.emitente,
    ambiente: "homologacao",
    serie: "1",
    numero: 7,
    codigoNumerico: "87654321",
    dataEmissao: new Date("2026-12-20T13:00:00Z"),
  });
  it("vira tpEmis 9 com hora e justificativa, sem mexer no original nem na numeração", () => {
    const off = paraContingenciaOffline(normal, new Date("2026-12-20T13:05:00Z"));
    const ide = off.NFe[0].infNFe.ide;
    expect(ide.tpEmis).toBe(9);
    expect(ide.dhCont).toBe("2026-12-20T10:05:00-03:00");
    expect(ide.xJust.length).toBeGreaterThanOrEqual(15);
    expect(ide.nNF).toBe(7);
    expect(ide.cNF).toBe("87654321");
    expect(normal.NFe[0].infNFe.ide.tpEmis).toBe(1);
  });
  it("exige justificativa de 15 a 256 caracteres e só aceita NFC-e", () => {
    expect(() => paraContingenciaOffline(normal, new Date(), "curta")).toThrow(/15 a 256/);
    const nfe55 = JSON.parse(JSON.stringify(normal));
    nfe55.NFe[0].infNFe.ide.mod = 55;
    expect(() => paraContingenciaOffline(nfe55, new Date())).toThrow(/modelo 65/);
  });
  it("só a conexão que nem abriu libera o mesmo número para a contingência", () => {
    expect(classificarFalhaEnvio("getaddrinfo EAI_AGAIN nfce.fazenda.sp.gov.br")).toBe("sem_envio");
    expect(classificarFalhaEnvio("connect ECONNREFUSED 200.1.1.1:443")).toBe("sem_envio");
    // Pode ter chegado: o número fica preso até alguém conferir.
    expect(classificarFalhaEnvio("connect ETIMEDOUT 200.1.1.1:443")).toBe("incerta");
    expect(classificarFalhaEnvio("timeout of 30000ms exceeded")).toBe("incerta");
    expect(classificarFalhaEnvio("socket hang up")).toBe("incerta");
    expect(classificarFalhaEnvio("NFCE_Autorizacao: Request failed with status code 503")).toBe("incerta");
    // 403 é certificado/acesso, 429 é limite: houve resposta, não é queda da SEFAZ.
    expect(classificarFalhaEnvio("Request failed with status code 403")).toBe("erro");
    expect(classificarFalhaEnvio("Request failed with status code 429")).toBe("erro");
    expect(classificarFalhaEnvio("Request failed with status code 400")).toBe("erro");
    expect(classificarFalhaEnvio("Rejeição: CNPJ do emitente inválido")).toBe("erro");
    expect(erroDeComunicacao("Request failed with status code 403")).toBe(false);
    expect(erroDeComunicacao("connect ETIMEDOUT 200.1.1.1:443")).toBe(true);
  });
  it("reenvio só resolve com autorização ou duplicidade da mesma chave", () => {
    expect(resultadoReenvio("100", "Autorizado o uso da NF-e").status).toBe("autorizado");
    const dup = resultadoReenvio("204", "Rejeição: Duplicidade de NF-e [nProt:135260000012345][dhAut:2026-12-27T10:00:00-03:00]");
    expect(dup).toMatchObject({ status: "autorizado", protocolo: "135260000012345" });
    expect(resultadoReenvio("204", "Rejeição: Duplicidade de NF-e").protocolo).toBeNull();
    // Mesmo número com outra chave: não afirma qual vale.
    const other = resultadoReenvio("539", "Rejeição: Duplicidade de NF-e com diferença na Chave de Acesso");
    expect(other.status).toBe("rejeitado");
    expect(other.mensagem).toMatch(/outra chave/);
    expect(other.mensagem).not.toMatch(/primeira tentativa/);
    expect(resultadoReenvio("704", "Rejeição: NFC-e com Data-Hora de emissão atrasada").status).toBe("rejeitado");
  });
  it("transmissão recusada não afirma autorização", () => {
    expect(contingencyRejection("225 - Rejeição: Falha no Schema XML")).toMatch(/^Recusada na transmissão/);
  });
  it("calcula a chave de acesso com o dígito do manual (módulo 11)", () => {
    // Exemplo do Manual de Orientação do Contribuinte: 5206 0433 0099 1100 2506 5501 2000 0007 8002 6730 1615
    const exemplo = {
      NFe: [{ infNFe: { ide: { cUF: 52, dhEmi: "2006-04-10T10:00:00-03:00", mod: 55, serie: "12", nNF: 780, tpEmis: 0, cNF: "26730161" }, emit: { CNPJCPF: "33009911002506" } } }],
    };
    expect(chaveDeAcesso(exemplo)).toBe("52060433009911002506550120000007800267301615");
    const key = chaveDeAcesso(normal)!;
    expect(key).toHaveLength(44);
    expect(key.slice(34, 35)).toBe("1");
    expect(key.slice(35, 43)).toBe("87654321");
    expect(chaveDeAcesso({})).toBeNull();
  });
});
