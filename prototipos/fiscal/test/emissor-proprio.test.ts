import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  type ClienteNfce, type ClienteNfse, type Emitente, EmissorProprio, FormaPagamento, type Servico, type Venda,
  dataHoraBrasilia, montarDps, montarNfce, ratearDesconto,
} from "../src/index.ts";

const EMIT: Emitente = {
  cnpj: "11.222.333/0001-81", razaoSocial: "PADARIA TESTE LTDA", inscricaoEstadual: "123.456.789.012", crt: 1,
  codigoMunicipioIbge: "3550308", opcaoSimplesNacional: 3,
  endereco: { logradouro: "RUA A", numero: "10", bairro: "CENTRO", municipio: "SAO PAULO", uf: "sp", cep: "01001-000" },
};

const venda = (extra: Partial<Venda> = {}): Venda => ({
  referencia: "v1", emitente: EMIT,
  itens: [
    { codigo: "P", descricao: "PAO", ncm: "1905.90.90", quantidade: 0.5, unidade: "KG", valorUnitarioCentavos: 1890 },
    { codigo: "C", descricao: "CAFE", ncm: "21011110", quantidade: 2, unidade: "UN", valorUnitarioCentavos: 500 },
  ],
  pagamentos: [{ forma: FormaPagamento.dinheiro, valorCentavos: 2000 }],
  descontoCentavos: 45,
  dataEmissao: new Date("2026-12-17T13:00:00Z"),
  ...extra,
});

const servico = (extra: Partial<Servico> = {}): Servico => ({
  referencia: "s1", emitente: EMIT, tomador: { nome: "Ana", cpf: "123.456.789-09" },
  descricao: "Corte", valorCentavos: 4550, codigoTributacaoNacional: "060101",
  dataEmissao: new Date("2026-12-17T13:00:00Z"), ...extra,
});

const dadosNfce = { emitente: EMIT, ambiente: "producao" as const, serie: "1", numero: 7, codigoNumerico: "12345678", dataEmissao: new Date("2026-12-17T13:00:00Z") };

describe("utilitários", () => {
  it("data/hora no horário de Brasília, sem milissegundos", () => {
    assert.equal(dataHoraBrasilia(new Date("2026-12-17T02:30:15.123Z")), "2026-12-16T23:30:15-03:00");
  });

  it("rateia desconto sem perder centavo", () => {
    const partes = ratearDesconto([945, 1000, 1], 100);
    assert.equal(partes.reduce((s, v) => s + v, 0), 100);
    assert.deepEqual(ratearDesconto([500, 500], 0), [0, 0]);
  });
});

describe("montarNfce", () => {
  it("monta NFC-e do Simples com totais, desconto rateado e troco", () => {
    const n = montarNfce(venda(), dadosNfce);
    const inf = n.NFe[0].infNFe;
    assert.equal(n.indSinc, 1);
    assert.equal(inf.ide.mod, 65);
    assert.equal(inf.ide.cUF, 35);
    assert.equal(inf.ide.tpAmb, 1);
    assert.equal(inf.ide.dhEmi, "2026-12-17T10:00:00-03:00");
    assert.equal(inf.emit.CNPJCPF, "11222333000181");
    assert.equal(inf.emit.IE, "123456789012");
    assert.equal(inf.emit.enderEmit.UF, "SP");
    assert.equal(inf.det[0].prod.NCM, "19059090");
    assert.equal(inf.det[0].prod.vProd, "9.45");
    assert.equal(inf.det[0].imposto.ICMS.ICMSSN102.CSOSN, 102);
    const somaDesc = inf.det.reduce((s: number, d: any) => s + Number(d.prod.vDesc ?? 0), 0);
    assert.equal(somaDesc.toFixed(2), "0.45");
    assert.equal(inf.total.ICMSTot.vProd, "19.45");
    assert.equal(inf.total.ICMSTot.vDesc, "0.45");
    assert.equal(inf.total.ICMSTot.vNF, "19.00");
    assert.equal(inf.pag.vTroco, "1.00");
    assert.equal(inf.dest, undefined);
  });

  it("vDesc vem antes de indTot (ordem do schema)", () => {
    const chaves = Object.keys(montarNfce(venda(), dadosNfce).NFe[0].infNFe.det[0].prod);
    assert.ok(chaves.indexOf("vDesc") < chaves.indexOf("indTot"));
  });

  it("dest logo depois de emit, cartão com grupo card, sem troco quando exato", () => {
    const n = montarNfce(venda({
      cpfConsumidor: "123.456.789-09", nomeConsumidor: "ANA",
      pagamentos: [{ forma: FormaPagamento.cartaoDebito, valorCentavos: 1900 }],
    }), dadosNfce);
    const inf = n.NFe[0].infNFe;
    const chaves = Object.keys(inf);
    assert.equal(chaves.indexOf("dest"), chaves.indexOf("emit") + 1);
    assert.deepEqual(inf.dest, { CPF: "12345678909", xNome: "ANA", indIEDest: 9 });
    assert.deepEqual(inf.pag.detPag[0].card, { tpIntegra: "2" });
    assert.equal(inf.pag.vTroco, undefined);
  });

  it("homologação usa a descrição obrigatória no primeiro item", () => {
    const n = montarNfce(venda(), { ...dadosNfce, ambiente: "homologacao" });
    assert.match(n.NFe[0].infNFe.det[0].prod.xProd, /HOMOLOGACAO - SEM VALOR FISCAL/);
    assert.equal(n.NFe[0].infNFe.det[1].prod.xProd, "CAFE");
  });

  it("explica o que falta no cadastro", () => {
    assert.throws(() => montarNfce(venda(), { ...dadosNfce, emitente: { ...EMIT, inscricaoEstadual: undefined } }),
      /inscrição estadual/);
    assert.throws(() => montarNfce(venda(), { ...dadosNfce, emitente: { ...EMIT, crt: 3 } }), /Simples Nacional/);
  });
});

describe("montarDps", () => {
  it("monta DPS nacional na ordem do schema, valor com 2 casas", () => {
    const { DPS } = montarDps(servico(), { emitente: EMIT, ambiente: "homologacao", serie: "1", numero: 12, dataEmissao: new Date("2026-12-17T13:00:00Z") });
    const i = DPS.infDps;
    assert.deepEqual(Object.keys(i), ["tpAmb", "dhEmi", "verAplic", "serie", "nDPS", "dCompet", "tpEmit", "cLocEmi", "prest", "toma", "serv", "valores"]);
    assert.equal(i.tpAmb, 2);
    assert.equal(i.nDPS, "12");
    assert.equal(i.dCompet, "2026-12-17");
    assert.deepEqual(Object.keys(i.prest.regTrib), ["opSimpNac", "regApTribSN", "regEspTrib"]);
    assert.deepEqual(i.toma, { CPF: "12345678909", xNome: "Ana" });
    assert.equal(i.valores.vServPrest.vServ, "45.50");
    assert.equal(i.serv.cServ.cTribNac, "060101");
  });

  it("MEI não manda regApTribSN; sem tomador não manda toma", () => {
    const { DPS } = montarDps(servico({ tomador: undefined }), {
      emitente: { ...EMIT, opcaoSimplesNacional: 2 }, ambiente: "producao", serie: "1", numero: 1, dataEmissao: new Date(),
    });
    assert.deepEqual(DPS.infDps.prest.regTrib, { opSimpNac: 2, regEspTrib: 0 });
    assert.equal(DPS.infDps.toma, undefined);
  });
});

function clientes() {
  const chamadas: Array<[string, any]> = [];
  const nfce: ClienteNfce = {
    async NFCE_Autorizacao(d) {
      chamadas.push(["nfce", d]);
      return [{ protNFe: { infProt: { cStat: "100", chNFe: "3".repeat(44), nProt: "135000000000001", xMotivo: "Autorizado o uso da NF-e" } }, xmlAssinado: "<NFe/>" }];
    },
    async NFCE_Cancelamento(e) { chamadas.push(["cancNfce", e]); return { ok: true }; },
  };
  const nfse: ClienteNfse = {
    async Autorizacao(d) { chamadas.push(["nfse", d]); return { success: true, response: { chaveAcesso: "9".repeat(50) } }; },
    async Consulta(d) { chamadas.push(["consNfse", d]); return { ok: true }; },
    async RegistrarEvento(d) { chamadas.push(["cancNfse", d]); return { ok: true }; },
  };
  return { nfce, nfse, chamadas };
}

describe("EmissorProprio", () => {
  it("emite NFC-e, guarda chave e protocolo, é idempotente e numera em sequência", async () => {
    const c = clientes();
    const em = new EmissorProprio({ emitente: EMIT, nfce: c.nfce, nfse: c.nfse, codigoNumerico: () => "11111111" });
    const r = await em.emitirNfce(venda());
    assert.equal(r.status, "autorizado");
    assert.equal(r.numero, "1");
    assert.equal(r.protocolo, "135000000000001");
    assert.equal(r.xml, "<NFe/>");
    assert.equal((await em.emitirNfce(venda())).numero, "1"); // mesma referência: não reemite
    assert.equal((await em.emitirNfce(venda({ referencia: "v2" }))).numero, "2");
    assert.equal(c.chamadas.filter(([t]) => t === "nfce").length, 2);
    assert.equal(c.chamadas[0][1].NFe[0].infNFe.ide.tpAmb, 2); // homologação por padrão
  });

  it("rejeição da SEFAZ vira status rejeitado e permite tentar de novo", async () => {
    const c = clientes();
    let primeira = true;
    c.nfce.NFCE_Autorizacao = async (d) => {
      if (primeira) { primeira = false; throw new Error("NFCE_Autorizacao: Rejeição: CSC inválido"); }
      return clientes().nfce.NFCE_Autorizacao(d);
    };
    const em = new EmissorProprio({ emitente: EMIT, nfce: c.nfce });
    const r = await em.emitirNfce(venda());
    assert.equal(r.status, "rejeitado");
    assert.match(r.mensagem!, /CSC/);
    assert.equal((await em.emitirNfce(venda())).status, "autorizado");
  });

  it("cancela NFC-e com chave, protocolo e cOrgao da UF", async () => {
    const c = clientes();
    const em = new EmissorProprio({ emitente: EMIT, nfce: c.nfce });
    await em.emitirNfce(venda());
    const r = await em.cancelarNfce("v1", "Cliente desistiu da compra");
    assert.equal(r.status, "cancelado");
    const ev = c.chamadas.find(([t]) => t === "cancNfce")![1].evento[0];
    assert.equal(ev.cOrgao, 35);
    assert.equal(ev.detEvento.nProt, "135000000000001");
    await assert.rejects(em.cancelarNfce("v1", "curta"), /15 a 255/);
  });

  it("emite e cancela NFS-e pela Sefin Nacional", async () => {
    const c = clientes();
    const em = new EmissorProprio({ emitente: EMIT, nfse: c.nfse });
    const r = await em.emitirNfse(servico());
    assert.equal(r.status, "autorizado");
    assert.equal(r.chave, "9".repeat(50));
    const canc = await em.cancelarNfse("s1", "Servico lancado em duplicidade");
    assert.equal(canc.status, "cancelado");
    const ev = c.chamadas.find(([t]) => t === "cancNfse")![1];
    assert.equal(ev.pedRegEvento.infPedReg.chNFSe, "9".repeat(50));
  });

  it("erro da Sefin mostra código e descrição", async () => {
    const c = clientes();
    c.nfse.Autorizacao = async () => {
      throw Object.assign(new Error("x"), { nfseErrorDetail: { codigo: "E0312", descricao: "cTribNac inválido" } });
    };
    const r = await new EmissorProprio({ emitente: EMIT, nfse: c.nfse }).emitirNfse(servico());
    assert.equal(r.status, "rejeitado");
    assert.equal(r.mensagem, "E0312: cTribNac inválido");
  });

  it("avisa quando o cliente da biblioteca não foi configurado", async () => {
    await assert.rejects(new EmissorProprio({ emitente: EMIT }).emitirNfce(venda()), /não configurado/);
  });
});
