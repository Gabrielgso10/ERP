import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  type Emitente, ErroProvedor, FocusNFe, FormaPagamento, ProvedorSimulado, type Servico, type Venda,
} from "../src/index.ts";

type Chamada = { metodo: string; url: string; headers: Record<string, string>; corpo?: any };

function fakeFetch(respostas: Array<[number, unknown]>) {
  const chamadas: Chamada[] = [];
  const fn = (async (url: string, init: RequestInit) => {
    chamadas.push({
      metodo: String(init.method), url, headers: init.headers as Record<string, string>,
      corpo: init.body ? JSON.parse(String(init.body)) : undefined,
    });
    const [status, body] = respostas.shift()!;
    return new Response(JSON.stringify(body), { status });
  }) as unknown as typeof fetch;
  return { fn, chamadas };
}

const EMIT: Emitente = { cnpj: "12.345.678/0001-95", codigoMunicipioIbge: "3550308" };

const venda = (): Venda => ({
  referencia: "v1", emitente: EMIT,
  itens: [
    { codigo: "P", descricao: "PAO", ncm: "19059090", quantidade: 0.5, unidade: "KG", valorUnitarioCentavos: 1890 },
    { codigo: "C", descricao: "CAFE", ncm: "21011110", quantidade: 2, unidade: "UN", valorUnitarioCentavos: 500 },
  ],
  pagamentos: [{ forma: FormaPagamento.dinheiro, valorCentavos: 2000 }],
  descontoCentavos: 45,
  dataEmissao: new Date("2026-12-17T13:00:00Z"),
});

const servico = (extra: Partial<Servico> = {}): Servico => ({
  referencia: "s1", emitente: EMIT, tomador: { nome: "Ana", cpf: "123.456.789-09" },
  descricao: "Corte", valorCentavos: 4500, codigoTributacaoNacional: "060101",
  dataCompetencia: "2026-12-17", dataEmissao: new Date("2026-12-17T13:00:00Z"), ...extra,
});

describe("NFC-e", () => {
  it("monta o payload e lê a autorização", async () => {
    const f = fakeFetch([[201, { status: "autorizado", numero: "12", chave_nfe: "NFe35",
      caminho_danfe: "/notas_fiscais_consumidor/NFe35.html" }]]);
    const r = await new FocusNFe({ token: "tok", fetch: f.fn }).emitirNfce(venda());
    const c = f.chamadas[0];
    assert.equal(c.metodo, "POST");
    assert.equal(c.url, "https://homologacao.focusnfe.com.br/v2/nfce?ref=v1");
    assert.equal(c.headers.Authorization, "Basic " + Buffer.from("tok:").toString("base64"));
    assert.equal(c.corpo.cnpj_emitente, "12345678000195");
    assert.equal(c.corpo.data_emissao, "2026-12-17T13:00:00Z");
    assert.equal(c.corpo.valor_produtos, "19.45");
    assert.equal(c.corpo.valor_total, "19.00");
    assert.equal(c.corpo.items[0].valor_bruto, "9.45");
    assert.equal(c.corpo.items[1].numero_item, 2);
    assert.deepEqual(c.corpo.formas_pagamento, [{ forma_pagamento: "01", valor_pagamento: "20.00" }]);
    assert.ok(!("cpf_destinatario" in c.corpo));
    assert.equal(r.status, "autorizado");
    assert.equal(r.urlDanfe, "https://homologacao.focusnfe.com.br/notas_fiscais_consumidor/NFe35.html");
  });

  it("trata rejeição da SEFAZ (422) como resultado, não exceção", async () => {
    const f = fakeFetch([[422, { status: "erro_autorizacao", mensagem_sefaz: "Rejeicao: NCM inexistente" }]]);
    const r = await new FocusNFe({ token: "tok", fetch: f.fn }).emitirNfce(venda());
    assert.equal(r.status, "rejeitado");
    assert.match(r.mensagem!, /NCM/);
  });

  it("lança ErroProvedor em token inválido", async () => {
    const f = fakeFetch([[403, { codigo: "permissao_negada", mensagem: "Token inválido" }]]);
    await assert.rejects(new FocusNFe({ token: "x", fetch: f.fn }).consultarNfce("v1"),
      (e: unknown) => e instanceof ErroProvedor && e.statusHttp === 403);
  });

  it("recusa pagamento menor que o total", async () => {
    const v = venda(); v.pagamentos = [{ forma: FormaPagamento.pix, valorCentavos: 100 }];
    await assert.rejects(new FocusNFe({ token: "tok", fetch: fakeFetch([]).fn }).emitirNfce(v));
  });

  it("cancela com justificativa válida", async () => {
    await assert.rejects(new FocusNFe({ token: "tok", fetch: fakeFetch([]).fn }).cancelarNfce("v1", "curta"));
    const f = fakeFetch([[200, { status: "cancelado" }]]);
    const r = await new FocusNFe({ token: "tok", fetch: f.fn }).cancelarNfce("v1", "Cliente desistiu da compra");
    assert.equal(f.chamadas[0].metodo, "DELETE");
    assert.equal(r.status, "cancelado");
  });
});

describe("NFS-e nacional", () => {
  it("emite (assíncrono) e consulta até autorizar", async () => {
    const f = fakeFetch([
      [202, { status: "processando_autorizacao" }],
      [200, { status: "autorizado", numero: 7, codigo_verificacao: "ABC", url_danfse: "https://x/danfse.pdf" }],
    ]);
    const focus = new FocusNFe({ token: "tok", fetch: f.fn });
    assert.equal((await focus.emitirNfse(servico())).status, "processando");
    const r = await focus.consultarNfse("s1");
    const c = f.chamadas[0];
    assert.equal(c.url, "https://homologacao.focusnfe.com.br/v2/nfsen?ref=s1");
    assert.equal(c.corpo.cpf_tomador, "12345678909");
    assert.equal(c.corpo.valor_servico, "45.00");
    assert.equal(c.corpo.codigo_tributacao_nacional_iss, "060101");
    assert.equal(c.corpo.data_competencia, "2026-12-17");
    assert.ok(!("inscricao_municipal_prestador" in c.corpo));
    assert.equal(f.chamadas[1].url, "https://homologacao.focusnfe.com.br/v2/nfsen/s1");
    assert.deepEqual([r.status, r.numero, r.chave], ["autorizado", "7", "ABC"]);
  });

  it("aceita atendimento sem tomador identificado", () => {
    assert.ok(!("razao_social_tomador" in FocusNFe.montarNfseNacional(servico({ tomador: undefined }))));
  });

  it("exige o município do prestador", async () => {
    await assert.rejects(new FocusNFe({ token: "tok", fetch: fakeFetch([]).fn })
      .emitirNfse(servico({ emitente: { cnpj: "1" } })));
  });
});

describe("Provedor simulado", () => {
  it("é idempotente pela referência e cancela", async () => {
    const p = new ProvedorSimulado();
    const a = await p.emitirNfce(venda());
    const b = await p.emitirNfce(venda());
    assert.equal(a.numero, b.numero);
    assert.equal((await p.cancelarNfce("v1", "Cliente desistiu da compra")).status, "cancelado");
  });
});
