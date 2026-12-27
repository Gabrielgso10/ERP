// Emissor fiscal PRÓPRIO e GRATUITO (sem tarifa por nota). Funções puras: montam o JSON
// que a biblioteca NFeWizard transforma em XML assinado. Portado de prototipos/fiscal
// (onde os XMLs foram validados contra os XSD oficiais com `npm run validar`).
//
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
  type Ambiente, type Emitente, type Servico, type Venda,
  totalItem, totalProdutos, totalVenda,
} from "./modelos";

// eslint-disable-next-line @typescript-eslint/no-explicit-any
export type Json = Record<string, any>;

/** Código IBGE da UF (cUF), usado na chave da NFC-e e nos eventos. */
export const CODIGO_UF: Record<string, number> = {
  RO: 11, AC: 12, AM: 13, RR: 14, PA: 15, AP: 16, TO: 17, MA: 21, PI: 22, CE: 23, RN: 24,
  PB: 25, PE: 26, AL: 27, SE: 28, BA: 29, MG: 31, ES: 32, RJ: 33, SP: 35, PR: 41, SC: 42,
  RS: 43, MS: 50, MT: 51, GO: 52, DF: 53,
};

const reais = (centavos: number): string => (centavos / 100).toFixed(2);
const digitos = (v: string): string => v.replace(/\D/g, "");
export const AMBIENTE: Record<Ambiente, 1 | 2> = { producao: 1, homologacao: 2 };

/** Justificativa de cancelamento: 15 a 255 caracteres (regra da SEFAZ e da Sefin). */
export function validarJustificativa(justificativa: string): string {
  const j = justificativa.trim();
  if (j.length < 15 || j.length > 255) {
    throw new Error("A justificativa de cancelamento precisa ter de 15 a 255 caracteres.");
  }
  return j;
}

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
  /** Retransmite NFC-e emitida em contingência (aceita o XML assinado). */
  NFCE_TransmitirContingencia(dados: Json | string): Promise<Json[]>;
}

/** Subconjunto de NFSe (@nfewizard/nfse) que usamos. */
export interface ClienteNfse {
  Autorizacao(dados: Json): Promise<Json>;
  Consulta(dados: { chaveAcesso: string }): Promise<Json>;
  RegistrarEvento(dados: Json): Promise<Json>;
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
      verProc: "ERP 1.0",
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
    verAplic: "ERP 1.0",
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


/** Justificativa padrão da contingência off-line (a SEFAZ exige de 15 a 256 caracteres). */
export const JUSTIFICATIVA_CONTINGENCIA = "Falha de comunicacao com a SEFAZ no momento da venda";

/**
 * Converte a NFC-e montada para contingência off-line (tpEmis 9): a nota é assinada e impressa
 * sem esperar a SEFAZ e precisa ser transmitida até o fim do primeiro dia útil seguinte.
 */
export function paraContingenciaOffline(payload: Json, quando: Date, justificativa = JUSTIFICATIVA_CONTINGENCIA): Json {
  const xJust = justificativa.trim();
  if (xJust.length < 15 || xJust.length > 256) throw new Error("A justificativa da contingência precisa ter de 15 a 256 caracteres.");
  const copia: Json = JSON.parse(JSON.stringify(payload));
  const notas: Json[] = Array.isArray(copia.NFe) ? copia.NFe : [copia.NFe];
  for (const nota of notas) {
    const ide = nota?.infNFe?.ide;
    if (!ide) throw new Error("NFC-e sem grupo ide.");
    if (ide.mod !== 65) throw new Error("Contingência off-line só vale para NFC-e (modelo 65).");
    ide.tpEmis = 9;
    ide.dhCont = dataHoraBrasilia(quando);
    ide.xJust = xJust;
  }
  return copia;
}

/**
 * Como uma exceção no envio deve ser tratada:
 * - "sem_envio": a conexão nem abriu (DNS, rota, conexão recusada). A SEFAZ não recebeu nada, então o
 *   mesmo número pode sair em contingência.
 * - "incerta": a conexão caiu ou estourou o tempo depois de aberta, ou a SEFAZ respondeu 5xx. A nota pode
 *   ter sido autorizada: o número não pode ser reaproveitado em contingência (Ajuste SINIEF 19/16,
 *   cláusula 11, §2º, I) e a situação precisa ser conferida antes de qualquer nova emissão.
 * - "erro": recusa HTTP (403 de certificado/acesso, 4xx), certificado ou validação local. Não é queda da
 *   SEFAZ nem rejeição fiscal: nada foi processado.
 */
export type FalhaEnvio = "sem_envio" | "incerta" | "erro";

export function classificarFalhaEnvio(mensagem: string): FalhaEnvio {
  if (/ECONNREFUSED|ENOTFOUND|EAI_AGAIN|EHOSTUNREACH|ENETUNREACH/i.test(mensagem)) return "sem_envio";
  if (/ETIMEDOUT|ECONNRESET|ECONNABORTED|EPIPE|socket hang up|timeout|Network Error|status code 5\d\d\b/i.test(mensagem)) {
    return "incerta";
  }
  return "erro";
}

/** Sem comunicação com a SEFAZ (antes ou durante o envio). HTTP 4xx não conta: houve resposta. */
export function erroDeComunicacao(mensagem: string): boolean {
  return classificarFalhaEnvio(mensagem) !== "erro";
}

/**
 * Resultado do reenvio, em emissão normal e com a mesma chave, de uma NFC-e cujo primeiro envio ficou sem
 * resposta. 204 (duplicidade) diz que a nota com esta chave já existe na SEFAZ. 539 diz que o número foi
 * usado com outra chave. Qualquer outra recusa mostra que a primeira tentativa não foi autorizada.
 */
export function resultadoReenvio(cStat: string, motivo: string): { status: "autorizado" | "rejeitado"; protocolo: string | null; mensagem: string } {
  const texto = `${cStat} - ${motivo}`.trim();
  if (cStat === "100") return { status: "autorizado", protocolo: null, mensagem: texto };
  if (cStat === "204") {
    const protocolo = motivo.match(/nProt\s*[:=]?\s*(\d{15})/i)?.[1] ?? null;
    return {
      status: "autorizado",
      protocolo,
      mensagem: `A primeira tentativa chegou e a nota já está autorizada na SEFAZ (${texto}).${
        protocolo ? "" : " Confira o protocolo na consulta pública pela chave."
      }`,
    };
  }
  if (cStat === "539") {
    return {
      status: "rejeitado",
      protocolo: null,
      mensagem: `O número desta nota já foi usado na SEFAZ com outra chave (${texto}). Confira as notas deste número antes de emitir de novo.`,
    };
  }
  return { status: "rejeitado", protocolo: null, mensagem: `Não foi autorizada: ${texto}. O número fica sem uso e deve ser inutilizado.` };
}

/** Chave de acesso (44 dígitos) da NFC-e montada, com o dígito verificador (módulo 11). */
export function chaveDeAcesso(payload: Json): string | null {
  const nota = Array.isArray(payload?.NFe) ? payload.NFe[0] : payload?.NFe;
  const ide = nota?.infNFe?.ide;
  const cnpj = String(nota?.infNFe?.emit?.CNPJCPF ?? nota?.infNFe?.emit?.CNPJ ?? "").replace(/\D/g, "");
  const dh = /^\d{2}(\d{2})-(\d{2})/.exec(String(ide?.dhEmi ?? ""));
  if (!ide || !dh || cnpj.length !== 14) return null;
  const pad = (v: unknown, n: number) => String(v ?? "").replace(/\D/g, "").padStart(n, "0");
  const base =
    pad(ide.cUF, 2) + dh[1] + dh[2] + cnpj + pad(ide.mod, 2) + pad(ide.serie, 3) + pad(ide.nNF, 9) + pad(ide.tpEmis, 1) + pad(ide.cNF, 8);
  if (base.length !== 43) return null;
  let soma = 0;
  for (let i = 0; i < 43; i++) soma += Number(base[42 - i]) * (2 + (i % 8));
  const resto = soma % 11;
  return base + (resto < 2 ? 0 : 11 - resto);
}

/** Mensagem para recusa da SEFAZ na transmissão da contingência (duplicidades são tratadas em resultadoReenvio). */
export function contingencyRejection(message: string): string {
  return `Recusada na transmissão da contingência: ${message}. Corrija e emita de novo.`.slice(0, 1000);
}
