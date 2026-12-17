// Cliente da API Focus NFe (v2) para NFC-e e NFS-e no padrão nacional.
// Docs: https://doc.focusnfe.com.br
// - Homologação: https://homologacao.focusnfe.com.br | Produção: https://api.focusnfe.com.br
// - Auth: HTTP Basic com o token da empresa como usuário e senha vazia.
// - NFC-e:          POST /v2/nfce?ref=REF   (resposta síncrona)
// - NFS-e nacional: POST /v2/nfsen?ref=REF  (assíncrona: consultar depois)
import {
  type Ambiente, type ResultadoEmissao, type Servico, type StatusDocumento, type Venda,
  totalItem, totalProdutos, totalVenda,
} from "./modelos.ts";
import { ErroProvedor, type ProvedorFiscal, validarJustificativa } from "./provedor.ts";

export const URLS: Record<Ambiente, string> = {
  homologacao: "https://homologacao.focusnfe.com.br",
  producao: "https://api.focusnfe.com.br",
};

const STATUS: Record<string, StatusDocumento> = {
  autorizado: "autorizado",
  processando_autorizacao: "processando",
  erro_autorizacao: "rejeitado",
  denegado: "rejeitado",
  cancelado: "cancelado",
};

const reais = (centavos: number): string => (centavos / 100).toFixed(2);
const digitos = (v: string): string => v.replace(/\D/g, "");
const dataHora = (d: Date): string => d.toISOString().replace(/\.\d{3}Z$/, "Z");

type Json = Record<string, any>;

export interface OpcoesFocus {
  token: string;
  ambiente?: Ambiente;
  fetch?: typeof fetch; // injetável para testes
}

export class FocusNFe implements ProvedorFiscal {
  readonly base: string;
  private readonly token: string;
  private readonly fetchFn: typeof fetch;

  constructor(opcoes: OpcoesFocus) {
    if (!opcoes.token) throw new Error("Token da Focus NFe não informado.");
    this.token = opcoes.token;
    this.base = URLS[opcoes.ambiente ?? "homologacao"];
    this.fetchFn = opcoes.fetch ?? fetch;
  }

  private async req(metodo: string, caminho: string, corpo?: Json): Promise<Json> {
    const headers: Record<string, string> = {
      Authorization: "Basic " + Buffer.from(`${this.token}:`).toString("base64"),
      Accept: "application/json",
    };
    if (corpo) headers["Content-Type"] = "application/json";
    const resp = await this.fetchFn(this.base + caminho, {
      method: metodo,
      headers,
      body: corpo ? JSON.stringify(corpo) : undefined,
    });
    const texto = await resp.text();
    let json: Json;
    try { json = texto ? JSON.parse(texto) : {}; } catch { json = { mensagem: texto }; }
    // 422 traz o documento com status de erro; outros 4xx/5xx são falha na chamada
    if (resp.status >= 400 && resp.status !== 422) {
      throw new ErroProvedor(
        `Focus NFe HTTP ${resp.status}: ${json.codigo ?? ""} ${json.mensagem ?? ""}`.trim(),
        resp.status, json);
    }
    return json;
  }

  private resultado(referencia: string, r: Json): ResultadoEmissao {
    const url = (c?: string) => (c && c.startsWith("/") ? this.base + c : c);
    const erros = Array.isArray(r.erros) ? r.erros.map((e: Json) => e.mensagem).join("; ") : undefined;
    return {
      referencia,
      status: STATUS[r.status] ?? "erro",
      numero: r.numero != null ? String(r.numero) : undefined,
      chave: r.chave_nfe ?? r.codigo_verificacao,
      urlDanfe: url(r.caminho_danfe ?? r.url_danfse ?? r.url),
      urlXml: url(r.caminho_xml_nota_fiscal),
      mensagem: r.mensagem_sefaz ?? r.mensagem ?? (erros || undefined),
      bruto: r,
    };
  }

  // ------------------------------------------------------------------ NFC-e
  static montarNfce(v: Venda): Json {
    const corpo: Json = {
      cnpj_emitente: digitos(v.emitente.cnpj),
      data_emissao: dataHora(v.dataEmissao ?? new Date()),
      natureza_operacao: "Venda ao consumidor",
      tipo_documento: 1,
      finalidade_emissao: 1,
      consumidor_final: 1,
      presenca_comprador: 1, // presencial
      modalidade_frete: 9,   // sem frete
      local_destino: 1,
      valor_produtos: reais(totalProdutos(v)),
      valor_desconto: reais(v.descontoCentavos ?? 0),
      valor_total: reais(totalVenda(v)),
      items: v.itens.map((i, n) => ({
        numero_item: n + 1,
        codigo_produto: i.codigo,
        descricao: i.descricao,
        codigo_ncm: i.ncm,
        cfop: i.cfop ?? "5102",
        unidade_comercial: i.unidade,
        quantidade_comercial: String(i.quantidade),
        valor_unitario_comercial: reais(i.valorUnitarioCentavos),
        unidade_tributavel: i.unidade,
        quantidade_tributavel: String(i.quantidade),
        valor_unitario_tributavel: reais(i.valorUnitarioCentavos),
        valor_bruto: reais(totalItem(i)),
        icms_origem: i.icmsOrigem ?? 0,
        icms_situacao_tributaria: i.icmsSituacaoTributaria ?? "102",
      })),
      formas_pagamento: v.pagamentos.map((p) => ({
        forma_pagamento: p.forma,
        valor_pagamento: reais(p.valorCentavos),
      })),
    };
    if (v.cpfConsumidor) {
      corpo.cpf_destinatario = digitos(v.cpfConsumidor);
      if (v.nomeConsumidor) corpo.nome_destinatario = v.nomeConsumidor;
    }
    return corpo;
  }

  async emitirNfce(venda: Venda): Promise<ResultadoEmissao> {
    const pago = venda.pagamentos.reduce((s, p) => s + p.valorCentavos, 0);
    if (pago < totalVenda(venda)) {
      throw new Error(`Pagamentos (${reais(pago)}) menores que o total da venda (${reais(totalVenda(venda))}).`);
    }
    const ref = encodeURIComponent(venda.referencia);
    return this.resultado(venda.referencia, await this.req("POST", `/v2/nfce?ref=${ref}`, FocusNFe.montarNfce(venda)));
  }

  async consultarNfce(referencia: string) {
    return this.resultado(referencia, await this.req("GET", `/v2/nfce/${encodeURIComponent(referencia)}`));
  }

  async cancelarNfce(referencia: string, justificativa: string) {
    const corpo = { justificativa: validarJustificativa(justificativa) };
    return this.resultado(referencia, await this.req("DELETE", `/v2/nfce/${encodeURIComponent(referencia)}`, corpo));
  }

  // --------------------------------------------------------- NFS-e nacional
  static montarNfseNacional(s: Servico): Json {
    const e = s.emitente;
    const emissao = s.dataEmissao ?? new Date();
    const corpo: Json = {
      data_emissao: dataHora(emissao),
      data_competencia: s.dataCompetencia ?? emissao.toISOString().slice(0, 10),
      codigo_municipio_emissora: e.codigoMunicipioIbge,
      cnpj_prestador: digitos(e.cnpj),
      codigo_opcao_simples_nacional: e.opcaoSimplesNacional ?? 3,
      regime_especial_tributacao: 0,
      codigo_municipio_prestacao: e.codigoMunicipioIbge,
      codigo_tributacao_nacional_iss: s.codigoTributacaoNacional,
      descricao_servico: s.descricao,
      valor_servico: reais(s.valorCentavos),
      tributacao_iss: 1,    // operação tributável
      tipo_retencao_iss: 1, // ISS não retido
    };
    // Omitir a IM quando o município não a cadastrou no emissor nacional
    if (e.inscricaoMunicipal) corpo.inscricao_municipal_prestador = e.inscricaoMunicipal;
    if (s.codigoNbs) corpo.codigo_nbs = s.codigoNbs;
    if (s.codigoTributacaoMunicipal) corpo.codigo_tributacao_municipal_iss = s.codigoTributacaoMunicipal;
    const t = s.tomador;
    if (t) {
      if (t.cnpj) corpo.cnpj_tomador = digitos(t.cnpj);
      else if (t.cpf) corpo.cpf_tomador = digitos(t.cpf);
      corpo.razao_social_tomador = t.nome;
      if (t.email) corpo.email_tomador = t.email;
    }
    return corpo;
  }

  async emitirNfse(servico: Servico): Promise<ResultadoEmissao> {
    if (!servico.emitente.codigoMunicipioIbge) throw new Error("Informe o código IBGE do município do prestador.");
    const ref = encodeURIComponent(servico.referencia);
    return this.resultado(servico.referencia,
      await this.req("POST", `/v2/nfsen?ref=${ref}`, FocusNFe.montarNfseNacional(servico)));
  }

  async consultarNfse(referencia: string) {
    return this.resultado(referencia, await this.req("GET", `/v2/nfsen/${encodeURIComponent(referencia)}`));
  }

  async cancelarNfse(referencia: string, justificativa: string) {
    const corpo = { justificativa: validarJustificativa(justificativa) };
    return this.resultado(referencia, await this.req("DELETE", `/v2/nfsen/${encodeURIComponent(referencia)}`, corpo));
  }
}
