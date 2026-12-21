// Emissor fiscal PRÓPRIO e GRATUITO (sem tarifa por nota).
//
// - NFC-e (padaria): o ERP monta, assina e envia direto para a SEFAZ do estado.
// - NFS-e (salão/barbearia): o ERP monta a DPS e envia direto para a API do
//   Sistema Nacional NFS-e (Sefin Nacional, gov.br), que é gratuita.
//
// Quem fala com a SEFAZ e com a Sefin é a biblioteca open source NFeWizard
// (pacotes @nfewizard/nfce e @nfewizard/nfse, licença GPL-3.0). Ela cuida de
// assinatura XML com o certificado A1, SOAP, QR Code da NFC-e, GZip/Base64 da DPS
// e mTLS. Este arquivo só traduz os modelos do ERP (modelos.ts) para o formato dela.
//
// Custos que continuam existindo (não dependem do ERP): o CNPJ do cliente e o
// certificado digital A1 dele (~R$ 100 a 250/ano, pago pelo próprio cliente).
// CSC da NFC-e (gerado no portal da SEFAZ) e emissor nacional da NFS-e são gratuitos.
import {
  type Ambiente, type Emitente, type ResultadoEmissao, type Servico, type Venda,
  totalItem, totalProdutos, totalVenda,
} from "./modelos.ts";
import { ErroProvedor, type ProvedorFiscal, validarJustificativa } from "./provedor.ts";

type Json = Record<string, any>;

/** Código IBGE da UF (cUF), usado na chave da NFC-e e nos eventos. */
export const CODIGO_UF: Record<string, number> = {
  RO: 11, AC: 12, AM: 13, RR: 14, PA: 15, AP: 16, TO: 17, MA: 21, PI: 22, CE: 23, RN: 24,
  PB: 25, PE: 26, AL: 27, SE: 28, BA: 29, MG: 31, ES: 32, RJ: 33, SP: 35, PR: 41, SC: 42,
  RS: 43, MS: 50, MT: 51, GO: 52, DF: 53,
};

const reais = (centavos: number): string => (centavos / 100).toFixed(2);
const digitos = (v: string): string => v.replace(/\D/g, "");
const AMBIENTE: Record<Ambiente, 1 | 2> = { producao: 1, homologacao: 2 };

/** Data/hora no formato da SEFAZ (AAAA-MM-DDThh:mm:ss-03:00), sempre no horário de Brasília. */
export function dataHoraBrasilia(d: Date): string {
  const local = new Date(d.getTime() - 3 * 3600_000);
  return local.toISOString().slice(0, 19) + "-03:00";
}

/**
 * Distribui o desconto da venda entre os itens, proporcional ao valor de cada um.
 * A SEFAZ exige que a soma dos vDesc dos itens seja igual ao vDesc total.
 */
export function ratearDesconto(valoresItens: number[], desconto: number): number[] {
  const total = valoresItens.reduce((s, v) => s + v, 0);
  if (!desconto || !total) return valoresItens.map(() => 0);
  const partes = valoresItens.map((v) => Math.floor((desconto * v) / total));
  let sobra = desconto - partes.reduce((s, v) => s + v, 0);
  // centavos que sobraram vão para os maiores itens
  const ordem = valoresItens.map((v, i) => [v, i] as const).sort((a, b) => b[0] - a[0]);
  for (let k = 0; sobra > 0; k = (k + 1) % ordem.length, sobra--) partes[ordem[k][1]]++;
  return partes;
}

function exigir<T>(valor: T | undefined | null | "", campo: string): T {
  if (valor === undefined || valor === null || valor === "") {
    throw new Error(`Emissor próprio: informe ${campo} no cadastro da empresa.`);
  }
  return valor as T;
}

// ------------------------------------------------------------------------
// Contratos mínimos das bibliotecas (permitem testar sem instalar nada)
// ------------------------------------------------------------------------

/** Subconjunto de NFCEWizard (@nfewizard/nfce) que usamos. */
export interface ClienteNfce {
  NFCE_Autorizacao(dados: Json): Promise<Json[]>;
  NFCE_Cancelamento(evento: Json): Promise<Json>;
}

/** Subconjunto de NFSe (@nfewizard/nfse) que usamos. */
export interface ClienteNfse {
  Autorizacao(dados: Json): Promise<Json>;
  Consulta(dados: { chaveAcesso: string }): Promise<Json>;
  RegistrarEvento(dados: Json): Promise<Json>;
}

/**
 * Numeração própria: com emissor próprio o ERP é quem controla o número da
 * NFC-e (por série) e da DPS. No app, isso vira uma tabela com UPDATE ... RETURNING
 * dentro da mesma transação da venda, para nunca repetir número.
 */
export interface Numeracao {
  proximo(tipo: "nfce" | "dps", serie: string): Promise<number>;
}

/** Guarda o que foi emitido (no app: colunas na tabela de vendas/atendimentos). */
export interface RegistroDocumentos {
  salvar(r: ResultadoEmissao & { tipo: "nfce" | "nfse" }): Promise<void>;
  buscar(referencia: string): Promise<(ResultadoEmissao & { tipo: "nfce" | "nfse" }) | undefined>;
}

export class NumeracaoEmMemoria implements Numeracao {
  private readonly atual = new Map<string, number>();
  async proximo(tipo: string, serie: string) {
    const k = `${tipo}:${serie}`;
    const n = (this.atual.get(k) ?? 0) + 1;
    this.atual.set(k, n);
    return n;
  }
}

export class RegistroEmMemoria implements RegistroDocumentos {
  readonly docs = new Map<string, ResultadoEmissao & { tipo: "nfce" | "nfse" }>();
  async salvar(r: ResultadoEmissao & { tipo: "nfce" | "nfse" }) { this.docs.set(r.referencia, r); }
  async buscar(ref: string) { return this.docs.get(ref); }
}

export interface OpcoesEmissorProprio {
  emitente: Emitente;
  ambiente?: Ambiente; // padrão: homologação
  nfce?: ClienteNfce;
  nfse?: ClienteNfse;
  numeracao?: Numeracao;
  registro?: RegistroDocumentos;
  serieNfce?: string; // padrão "1"
  serieDps?: string; // padrão "1"
  /** Gerador do cNF (8 dígitos aleatórios da chave). Injetável para testes. */
  codigoNumerico?: () => string;
  agora?: () => Date;
}

// ------------------------------------------------------------------------
// Tradução: modelos do ERP -> layout NFeWizard
// ------------------------------------------------------------------------

export interface DadosNfce {
  emitente: Emitente;
  ambiente: Ambiente;
  serie: string;
  numero: number;
  codigoNumerico: string;
  dataEmissao: Date;
}

/** Monta o JSON da NFC-e (modelo 65) no formato do @nfewizard/nfce. */
export function montarNfce(v: Venda, d: DadosNfce): Json {
  const e = d.emitente;
  const end = exigir(e.endereco, "o endereço");
  const uf = exigir(end.uf, "a UF").toUpperCase();
  const cUF = exigir(CODIGO_UF[uf], `uma UF válida (${uf})`);
  const cMun = Number(exigir(e.codigoMunicipioIbge, "o código IBGE do município"));
  const crt = e.crt ?? 1;
  const simples = crt === 1 || crt === 2 || crt === 4;

  const brutos = v.itens.map(totalItem);
  const descontos = ratearDesconto(brutos, v.descontoCentavos ?? 0);
  const vProd = totalProdutos(v);
  const vNF = totalVenda(v);

  const det = v.itens.map((i, n) => {
    const prod: Json = {
      cProd: i.codigo,
      cEAN: "SEM GTIN",
      xProd: d.ambiente === "homologacao" && n === 0
        ? "NOTA FISCAL EMITIDA EM AMBIENTE DE HOMOLOGACAO - SEM VALOR FISCAL" // exigido pela SEFAZ
        : i.descricao,
      NCM: digitos(i.ncm),
      CFOP: Number(i.cfop ?? "5102"),
      uCom: i.unidade,
      qCom: Number(i.quantidade.toFixed(4)),
      vUnCom: reais(i.valorUnitarioCentavos),
      vProd: reais(brutos[n]),
      cEANTrib: "SEM GTIN",
      uTrib: i.unidade,
      qTrib: Number(i.quantidade.toFixed(4)),
      vUnTrib: reais(i.valorUnitarioCentavos),
      // A ordem das chaves vira a ordem das tags no XML, e o schema da SEFAZ exige vDesc antes de indTot
      ...(descontos[n] ? { vDesc: reais(descontos[n]) } : {}),
      indTot: 1,
    };
    const imposto: Json = simples
      ? {
        ICMS: { ICMSSN102: { orig: i.icmsOrigem ?? 0, CSOSN: Number(i.icmsSituacaoTributaria ?? "102") } },
        // Simples Nacional: PIS/COFINS recolhidos no DAS, CST 49 com valores zerados
        PIS: { PISOutr: { CST: "49", vBC: 0, pPIS: 0, vPIS: 0 } },
        COFINS: { COFINSOutr: { CST: "49", vBC: 0, pCOFINS: 0, vCOFINS: 0 } },
      }
      : (() => { throw new Error("Emissor próprio: por enquanto só empresas do Simples Nacional/MEI (CRT 1, 2 ou 4)."); })();
    return { prod, imposto };
  });

  const pago = v.pagamentos.reduce((s, p) => s + p.valorCentavos, 0);
  const detPag = v.pagamentos.map((p) => {
    const dp: Json = { indPag: 0, tPag: p.forma, vPag: reais(p.valorCentavos) };
    // Cartão exige o grupo card; 2 = maquininha não integrada ao ERP
    if (p.forma === "03" || p.forma === "04") dp.card = { tpIntegra: "2" };
    return dp;
  });

  const zero = "0.00";
  const infNFe: Json = {
    ide: {
      cUF,
      cNF: d.codigoNumerico,
      natOp: "VENDA AO CONSUMIDOR",
      mod: 65,
      serie: d.serie,
      nNF: d.numero,
      dhEmi: dataHoraBrasilia(d.dataEmissao),
      tpNF: 1,
      idDest: 1,
      cMunFG: cMun,
      tpImp: 4, // DANFE NFC-e
      tpEmis: 1,
      tpAmb: AMBIENTE[d.ambiente],
      finNFe: 1,
      indFinal: 1,
      indPres: 1, // presencial
      procEmi: 0,
      verProc: "ERP 0.1",
    },
    emit: {
      CNPJCPF: digitos(e.cnpj),
      xNome: exigir(e.razaoSocial, "a razão social"),
      ...(e.nomeFantasia ? { xFant: e.nomeFantasia } : {}),
      enderEmit: {
        xLgr: end.logradouro,
        nro: end.numero,
        ...(end.complemento ? { xCpl: end.complemento } : {}),
        xBairro: end.bairro,
        cMun,
        xMun: end.municipio,
        UF: uf,
        CEP: digitos(end.cep),
        cPais: 1058,
        xPais: "BRASIL",
        ...(end.telefone ? { fone: digitos(end.telefone) } : {}),
      },
      IE: digitos(exigir(e.inscricaoEstadual, "a inscrição estadual")),
      CRT: crt,
    },
    // dest precisa vir logo depois de emit (ordem do schema)
    ...(v.cpfConsumidor
      ? { dest: { CPF: digitos(v.cpfConsumidor), ...(v.nomeConsumidor ? { xNome: v.nomeConsumidor } : {}), indIEDest: 9 } }
      : {}),
    det,
    total: {
      ICMSTot: {
        vBC: zero, vICMS: zero, vICMSDeson: zero, vFCP: zero, vBCST: zero, vST: zero,
        vFCPST: zero, vFCPSTRet: zero, vProd: reais(vProd), vFrete: zero, vSeg: zero,
        vDesc: reais(v.descontoCentavos ?? 0), vII: zero, vIPI: zero, vIPIDevol: zero,
        vPIS: zero, vCOFINS: zero, vOutro: zero, vNF: reais(vNF),
      },
    },
    transp: { modFrete: 9 },
    pag: { detPag, ...(pago > vNF ? { vTroco: reais(pago - vNF) } : {}) },
  };
  return { idLote: d.numero, indSinc: 1, NFe: [{ infNFe }] };
}

export interface DadosDps {
  emitente: Emitente;
  ambiente: Ambiente;
  serie: string;
  numero: number;
  dataEmissao: Date;
}

/** Monta a DPS do padrão nacional (Sefin Nacional) no formato do @nfewizard/nfse. */
export function montarDps(s: Servico, d: DadosDps): Json {
  const e = d.emitente;
  const cMun = exigir(e.codigoMunicipioIbge, "o código IBGE do município");
  const opSimpNac = e.opcaoSimplesNacional ?? 3;
  // A ordem das chaves vira a ordem das tags no XML: siga a do schema DPS_v1.01
  const prest: Json = {
    CNPJ: digitos(e.cnpj),
    ...(e.inscricaoMunicipal ? { IM: e.inscricaoMunicipal } : {}),
    regTrib: {
      opSimpNac,
      ...(opSimpNac === 3 ? { regApTribSN: 1 } : {}), // ME/EPP: tributos apurados pelo Simples
      regEspTrib: 0,
    },
  };
  const t = s.tomador;
  const toma: Json | undefined = t
    ? {
      ...(t.cnpj ? { CNPJ: digitos(t.cnpj) } : t.cpf ? { CPF: digitos(t.cpf) } : {}),
      xNome: t.nome,
      ...(t.email ? { email: t.email } : {}),
    }
    : undefined;

  const infDps: Json = {
    tpAmb: AMBIENTE[d.ambiente],
    dhEmi: dataHoraBrasilia(d.dataEmissao),
    verAplic: "ERP 0.1",
    serie: d.serie,
    nDPS: String(d.numero),
    dCompet: s.dataCompetencia ?? dataHoraBrasilia(s.dataEmissao ?? d.dataEmissao).slice(0, 10),
    tpEmit: 1, // emitido pelo prestador
    cLocEmi: cMun,
    prest,
    ...(toma ? { toma } : {}),
    serv: {
      locPrest: { cLocPrestacao: cMun },
      cServ: {
        cTribNac: s.codigoTributacaoNacional,
        ...(s.codigoTributacaoMunicipal ? { cTribMun: s.codigoTributacaoMunicipal } : {}),
        xDescServ: s.descricao,
        ...(s.codigoNbs ? { cNBS: s.codigoNbs } : {}),
      },
    },
    valores: {
      vServPrest: { vServ: reais(s.valorCentavos) }, // string "45.50": o schema exige 2 casas
      trib: {
        tribMun: { tribISSQN: 1, tpRetISSQN: 1 }, // tributável, ISS não retido
        // Não informa valor estimado de tributos (indTotTrib=0, Decreto 8.264/2014)
        totTrib: { indTotTrib: 0 },
      },
    },
  };
  return { DPS: { infDps } };
}

// ------------------------------------------------------------------------
// Provedor
// ------------------------------------------------------------------------

export class EmissorProprio implements ProvedorFiscal {
  readonly emitente: Emitente;
  readonly ambiente: Ambiente;
  private readonly nfce?: ClienteNfce;
  private readonly nfse?: ClienteNfse;
  private readonly numeracao: Numeracao;
  private readonly registro: RegistroDocumentos;
  private readonly serieNfce: string;
  private readonly serieDps: string;
  private readonly codigoNumerico: () => string;
  private readonly agora: () => Date;

  constructor(o: OpcoesEmissorProprio) {
    this.emitente = o.emitente;
    this.ambiente = o.ambiente ?? "homologacao";
    this.nfce = o.nfce;
    this.nfse = o.nfse;
    this.numeracao = o.numeracao ?? new NumeracaoEmMemoria();
    this.registro = o.registro ?? new RegistroEmMemoria();
    this.serieNfce = o.serieNfce ?? "1";
    this.serieDps = o.serieDps ?? "1";
    this.codigoNumerico = o.codigoNumerico
      ?? (() => String(Math.floor(Math.random() * 1e8)).padStart(8, "0"));
    this.agora = o.agora ?? (() => new Date());
  }

  private exigirNfce(): ClienteNfce {
    if (!this.nfce) throw new Error("Cliente NFC-e não configurado (veja criarEmissorProprio).");
    return this.nfce;
  }

  private exigirNfse(): ClienteNfse {
    if (!this.nfse) throw new Error("Cliente NFS-e não configurado (veja criarEmissorProprio).");
    return this.nfse;
  }

  private async existente(ref: string) {
    const r = await this.registro.buscar(ref);
    return r && r.status !== "rejeitado" && r.status !== "erro" ? r : undefined;
  }

  // ------------------------------------------------------------------ NFC-e
  async emitirNfce(venda: Venda): Promise<ResultadoEmissao> {
    const ja = await this.existente(venda.referencia); // idempotente: não emite duas vezes
    if (ja) return ja;
    if (venda.pagamentos.reduce((s, p) => s + p.valorCentavos, 0) < totalVenda(venda)) {
      throw new Error("Pagamentos menores que o total da venda.");
    }
    const cliente = this.exigirNfce();
    const numero = await this.numeracao.proximo("nfce", this.serieNfce);
    const dados = montarNfce(venda, {
      emitente: this.emitente, ambiente: this.ambiente, serie: this.serieNfce, numero,
      codigoNumerico: this.codigoNumerico(), dataEmissao: venda.dataEmissao ?? this.agora(),
    });
    let r: ResultadoEmissao & { tipo: "nfce" };
    try {
      // A NFCEWizard devolve a lista de notas do lote: [{ NFe, protNFe: { infProt }, xmlAssinado }]
      const resp = await cliente.NFCE_Autorizacao(dados);
      const item = Array.isArray(resp) ? resp[0] : resp;
      const infProt = item?.protNFe?.infProt;
      const prot: Json = (Array.isArray(infProt) ? infProt[0] : infProt) ?? {};
      const cStat = String(prot.cStat ?? "");
      r = {
        tipo: "nfce", referencia: venda.referencia,
        // 100 = autorizado; 000 = gerada em contingência offline (falta transmitir)
        status: cStat === "100" ? "autorizado" : cStat === "000" ? "processando" : "rejeitado",
        numero: String(numero), chave: prot.chNFe, protocolo: prot.nProt, xml: item?.xmlAssinado,
        mensagem: prot.xMotivo, bruto: resp,
      };
    } catch (err) {
      // A biblioteca lança erro em rejeições da SEFAZ (ex.: "Rejeição: ...")
      r = {
        tipo: "nfce", referencia: venda.referencia, status: "rejeitado", numero: String(numero),
        mensagem: (err as Error).message, bruto: err,
      };
    }
    await this.registro.salvar(r);
    return r;
  }

  async consultarNfce(referencia: string): Promise<ResultadoEmissao> {
    const r = await this.registro.buscar(referencia);
    if (!r) throw new Error(`NFC-e ${referencia} não encontrada.`);
    return r;
  }

  async cancelarNfce(referencia: string, justificativa: string): Promise<ResultadoEmissao> {
    const xJust = validarJustificativa(justificativa);
    const r = await this.registro.buscar(referencia);
    if (!r) throw new Error(`NFC-e ${referencia} não encontrada.`);
    const protocolo = r.protocolo;
    if (r.status !== "autorizado" || !r.chave || !protocolo) {
      throw new Error("Só dá para cancelar NFC-e autorizada (com chave e protocolo).");
    }
    const uf = exigir(this.emitente.endereco?.uf, "a UF").toUpperCase();
    try {
      const resp = await this.exigirNfce().NFCE_Cancelamento({
        idLote: Date.now(),
        evento: [{
          cOrgao: CODIGO_UF[uf],
          tpAmb: AMBIENTE[this.ambiente],
          CNPJ: digitos(this.emitente.cnpj),
          chNFe: r.chave,
          dhEvento: dataHoraBrasilia(this.agora()),
          tpEvento: "110111",
          nSeqEvento: 1,
          verEvento: "1.00",
          detEvento: { descEvento: "Cancelamento", nProt: protocolo, xJust },
        }],
      });
      const novo = { ...r, status: "cancelado" as const, mensagem: "Cancelada", bruto: resp };
      await this.registro.salvar(novo);
      return novo;
    } catch (err) {
      throw new ErroProvedor(`SEFAZ recusou o cancelamento: ${(err as Error).message}`, undefined, err);
    }
  }

  // ---------------------------------------------------- NFS-e (Sefin Nacional)
  async emitirNfse(servico: Servico): Promise<ResultadoEmissao> {
    const ja = await this.existente(servico.referencia);
    if (ja) return ja;
    const cliente = this.exigirNfse();
    const numero = await this.numeracao.proximo("dps", this.serieDps);
    const dados = montarDps(servico, {
      emitente: this.emitente, ambiente: this.ambiente, serie: this.serieDps, numero,
      dataEmissao: servico.dataEmissao ?? this.agora(),
    });
    let r: ResultadoEmissao & { tipo: "nfse" };
    try {
      const resp = await cliente.Autorizacao(dados);
      const chave = resp.response?.chaveAcesso;
      r = {
        tipo: "nfse", referencia: servico.referencia, status: chave ? "autorizado" : "rejeitado",
        numero: String(numero), chave, mensagem: chave ? "Autorizada" : "Sem chave de acesso na resposta",
        bruto: resp,
      };
    } catch (err) {
      const det = (err as Json)?.nfseErrorDetail;
      r = {
        tipo: "nfse", referencia: servico.referencia, status: "rejeitado", numero: String(numero),
        mensagem: det ? `${det.codigo}: ${det.descricao ?? ""} ${det.complemento ?? ""}`.trim() : (err as Error).message,
        bruto: err,
      };
    }
    await this.registro.salvar(r);
    return r;
  }

  async consultarNfse(referencia: string): Promise<ResultadoEmissao> {
    const r = await this.registro.buscar(referencia);
    if (!r) throw new Error(`NFS-e ${referencia} não encontrada.`);
    if (r.chave && this.nfse) {
      const resp = await this.nfse.Consulta({ chaveAcesso: r.chave });
      return { ...r, bruto: resp };
    }
    return r;
  }

  async cancelarNfse(referencia: string, justificativa: string): Promise<ResultadoEmissao> {
    const xMotivo = validarJustificativa(justificativa);
    const r = await this.registro.buscar(referencia);
    if (!r || r.status !== "autorizado" || !r.chave) throw new Error("Só dá para cancelar NFS-e autorizada.");
    const resp = await this.exigirNfse().RegistrarEvento({
      chaveAcesso: r.chave,
      pedRegEvento: {
        infPedReg: {
          tpAmb: AMBIENTE[this.ambiente],
          verAplic: "ERP 0.1",
          dhEvento: dataHoraBrasilia(this.agora()),
          chNFSe: r.chave,
          e101101: { xDesc: "Cancelamento de NFS-e", cMotivo: 9, xMotivo },
        },
      },
    });
    const novo = { ...r, status: "cancelado" as const, mensagem: "Cancelada", bruto: resp };
    await this.registro.salvar(novo);
    return novo;
  }
}

// ------------------------------------------------------------------------
// Fábrica com as bibliotecas reais (carregadas só quando usadas)
// ------------------------------------------------------------------------

export interface ConfigCertificado {
  /** Caminho do .pfx do certificado A1 da empresa cliente (ou o conteúdo em Buffer). */
  certificado: string | Buffer;
  senha: string;
  /** CSC de NFC-e, gerado de graça no portal da SEFAZ do estado. */
  idCsc?: number;
  csc?: string;
  /** Pasta para XMLs e logs (a lei exige guardar os XMLs por 5 anos). */
  pasta?: string;
}

export async function criarEmissorProprio(
  emitente: Emitente, cert: ConfigCertificado, opcoes: Omit<OpcoesEmissorProprio, "emitente" | "nfce" | "nfse"> = {},
): Promise<EmissorProprio> {
  const ambiente = opcoes.ambiente ?? "homologacao";
  const uf = exigir(emitente.endereco?.uf, "a UF").toUpperCase();
  const pasta = cert.pasta ?? "tmp";
  const dfe = {
    pathCertificado: cert.certificado,
    senhaCertificado: cert.senha,
    UF: uf,
    CPFCNPJ: digitos(emitente.cnpj),
    armazenarXMLAutorizacao: true,
    pathXMLAutorizacao: `${pasta}/autorizados`,
    armazenarXMLRetorno: true,
    pathXMLRetorno: `${pasta}/retornos`,
    armazenarXMLConsulta: false,
  };
  const lib = {
    connection: { timeout: 30000 },
    log: { exibirLogNoConsole: false, armazenarLogs: true, pathLogs: `${pasta}/logs` },
    useForSchemaValidation: "validateSchemaJsBased" as const, // não precisa de Java
  };

  let nfce: ClienteNfce | undefined;
  if (cert.csc && cert.idCsc) {
    const { NFCEWizard } = await import("@nfewizard/nfce");
    const w = new NFCEWizard();
    await w.NFE_LoadEnvironment({
      config: { dfe, nfe: { ambiente: AMBIENTE[ambiente], versaoDF: "4.00", idCSC: cert.idCsc, tokenCSC: cert.csc }, lib },
    });
    nfce = w as unknown as ClienteNfce;
  }
  const { default: NFSe } = await import("@nfewizard/nfse");
  const nfse = new NFSe({ dfe, nfse: { ambiente: AMBIENTE[ambiente], versao: "1.01" }, lib }) as unknown as ClienteNfse;

  return new EmissorProprio({ ...opcoes, emitente, ambiente, nfce, nfse });
}
