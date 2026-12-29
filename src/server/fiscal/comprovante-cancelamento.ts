import "server-only";
import { readFileSync } from "node:fs";
import path from "node:path";
import { DOMParser } from "@xmldom/xmldom";
import { parseXml, type Document as XsdDocument } from "libxmljs2";
import { SignedXml } from "xml-crypto";
import { AMBIENTE, dataHoraBrasilia, type Json } from "@/lib/fiscal/emissor";

const NS = "http://www.portalfiscal.inf.br/nfe";
const DSIG = "http://www.w3.org/2000/09/xmldsig#";

/** O que foi e o que voltou da SEFAZ no cancelamento, como texto. */
export type Troca = { enviado: string; recebido: string };

export type PedidoCancelamento = {
  lote: number;
  uf: number;
  ambiente: number;
  cnpj: string;
  chave: string;
  /** Protocolo da autorização da nota. */
  autorizacao: string;
  /** Protocolo do evento, já confirmado na resposta. */
  protocolo: string;
  /** dhEvento enviado. */
  data: string;
  motivo: string;
};

/**
 * Cancela pela biblioteca e guarda a troca com a SEFAZ. A biblioteca devolve só um resumo em JSON, sem o
 * evento assinado, e grava todos os retornos no mesmo arquivo. O transporte é o deste cliente, criado
 * para um único pedido, e volta ao original no fim.
 */
export async function cancelarComTroca(cliente: Json, evento: Json): Promise<Json> {
  const http = cliente.axios;
  let troca: Troca | undefined;
  cliente.axios = {
    post: async (url: string, dados: unknown, opcoes: unknown) => {
      const resposta = await http.post(url, dados, opcoes);
      troca = { enviado: String(dados), recebido: String(resposta.data ?? "") };
      return resposta;
    },
  };
  try {
    return { ...(await cliente.NFCE_Cancelamento(evento)), troca };
  } finally {
    cliente.axios = http;
  }
}

let esquema: XsdDocument | undefined;

/** Esquema oficial do procEventoNFe de cancelamento, que vem com a biblioteca fiscal. */
function cumpreEsquema(xml: string): boolean {
  if (!esquema) {
    const pasta = path.join(/*turbopackIgnore: true*/ process.cwd(), "node_modules/@nfewizard/shared/resources/schemas/");
    try {
      esquema = parseXml(readFileSync(path.join(pasta, "procEventoCancNFe_v1.00.xsd"), "utf8"), { baseUrl: pasta });
    } catch (err) {
      console.error("Esquema do cancelamento indisponível; o comprovante não pode ser conferido.", err);
      return false;
    }
  }
  return parseXml(xml).validate(esquema);
}

function ler(xml: string): Document {
  const falha = (m: string) => {
    throw new Error(m);
  };
  // Comentário, CDATA, DOCTYPE e instrução de processamento não têm lugar aqui e podem esconder conteúdo.
  if (/<!|<\?(?!xml\s)/.test(xml)) falha("XML recusado");
  return new DOMParser({ errorHandler: { warning: falha, error: falha, fatalError: falha } }).parseFromString(xml.replace(/^\uFEFF/, ""), "text/xml") as unknown as Document;
}

const filhos = (el: Element) => Array.from({ length: el.childNodes.length }, (_, i) => el.childNodes[i]).filter((n): n is Element => n.nodeType === 1);

function unico(doc: Document, nome: string): Element {
  const achados = doc.getElementsByTagNameNS("*", nome);
  if (achados.length !== 1 || achados[0].namespaceURI !== NS || achados[0].prefix) throw new Error(`${nome} ausente, repetido ou fora do namespace`);
  return achados[0];
}

/** Prefixo dependeria de declaração que ficou fora do trecho, e atributo xsi: muda a leitura do esquema. */
const PREFIXO = /<\/?[\w.-]+:|\s(?!xmlns)[\w.-]+:[\w.-]+\s*=/;

/** O trecho original, sem mudar um byte. */
function trecho(xml: string, nome: string): string {
  const achados = xml.match(new RegExp(`<${nome}[\\s>][\\s\\S]*?</${nome}>`, "g"));
  if (achados?.length !== 1) throw new Error(`${nome} fora do formato`);
  return achados[0];
}

function assinaturaValida(xml: string, assinatura: Element, id: string): boolean {
  const cert = assinatura.getElementsByTagNameNS(DSIG, "X509Certificate");
  if (cert.length !== 1) return false;
  const pem = (cert[0].textContent ?? "").replace(/\s/g, "").match(/.{1,64}/g)?.join("\n");
  const check = new SignedXml({ publicCert: `-----BEGIN CERTIFICATE-----\n${pem}\n-----END CERTIFICATE-----` });
  check.loadSignature(assinatura as unknown as Node);
  const refs = check.getReferences();
  return refs.length === 1 && refs[0].uri === `#${id}` && check.checkSignature(xml);
}

/** Cada valor é o do pedido. O esquema já garantiu que os elementos são os previstos e não se repetem. */
const coincide = (el: Element, valores: Record<string, string>) =>
  Object.entries(valores).every(([nome, valor]) => filhos(el).filter((e) => e.localName === nome).map((e) => e.textContent).join() === valor);

/** Esquema oficial, coerência com o pedido e assinatura do evento. Lança ou devolve false se algo não conferir. */
function confere(xml: string, p: PedidoCancelamento): boolean {
  const raiz = ler(xml).documentElement;
  if (raiz.localName !== "procEventoNFe" || PREFIXO.test(xml) || !cumpreEsquema(xml)) return false;
  const [evento, retorno] = filhos(raiz);
  const [infEvento, assinatura] = filhos(evento);
  const [infRetorno] = filhos(retorno);
  const id = `ID110111${p.chave}01`;
  const comum = { cOrgao: String(p.uf), tpAmb: String(p.ambiente), chNFe: p.chave, tpEvento: "110111", nSeqEvento: "1" };
  return (
    infEvento.getAttribute("Id") === id &&
    coincide(infEvento, { ...comum, CNPJ: p.cnpj, dhEvento: p.data }) &&
    coincide(filhos(infEvento).at(-1)!, { nProt: p.autorizacao, xJust: p.motivo }) &&
    coincide(infRetorno, { ...comum, cStat: "135", nProt: p.protocolo }) &&
    assinaturaValida(xml, assinatura, id)
  );
}

/**
 * Comprovante do cancelamento (procEventoNFe): o evento assinado mais o registro da SEFAZ, como foram e
 * como vieram, conferidos com o esquema oficial, com o pedido e com a assinatura do evento.
 *
 * Nunca lança. Se algo não conferir, devolve null: o cancelamento já confirmado vale do mesmo jeito, nada
 * é reenviado, e quem mostra a nota avisa que falta o arquivo.
 */
export function xmlCancelamento(troca: Troca | undefined, pedido: PedidoCancelamento): string | null {
  if (!troca) return null;
  try {
    unico(ler(troca.enviado), "evento");
    const lote = unico(ler(troca.recebido), "retEvento").parentNode as Element;
    if (lote.localName !== "retEnvEvento" || lote.namespaceURI !== NS) return null;
    if (!coincide(lote, { idLote: String(pedido.lote), cStat: "128", tpAmb: String(pedido.ambiente) })) return null;
    const xml = `<?xml version="1.0" encoding="UTF-8"?><procEventoNFe versao="1.00" xmlns="${NS}">${trecho(troca.enviado, "evento")}${trecho(troca.recebido, "retEvento")}</procEventoNFe>`;
    return confere(xml, pedido) ? xml : null;
  } catch {
    return null;
  }
}

type Nota = { kind: string; status: string; environment: "homologacao" | "producao" | "simulacao"; accessKey: string | null; protocol: string | null; cancelEvent: unknown };

const cancelada = (d: Nota) => d.kind === "nfce" && d.status === "cancelado" && d.environment !== "simulacao";

/**
 * O comprovante guardado desta nota, ou null. Tela, download, planilha e ZIP usam esta mesma resposta. É a
 * conferência completa outra vez, contra o pedido gravado com a nota: só sai arquivo válido.
 */
export function xmlDoCancelamento(d: Nota): string | null {
  const e = d.cancelEvent as { xml?: unknown; lote: number; data: string; motivo: string; protocolo: string } | null;
  if (!cancelada(d) || typeof e?.xml !== "string" || !d.accessKey || !d.protocol) return null;
  try {
    const pedido = {
      lote: e.lote, uf: Number(d.accessKey.slice(0, 2)), ambiente: AMBIENTE[d.environment as "homologacao" | "producao"], cnpj: d.accessKey.slice(6, 20), chave: d.accessKey,
      autorizacao: d.protocol, protocolo: e.protocolo, data: dataHoraBrasilia(new Date(e.data)), motivo: e.motivo,
    };
    return confere(e.xml, pedido) ? e.xml : null;
  } catch {
    return null;
  }
}

/** NFC-e cancelada sem comprovante válido: conferida à mão, anterior a este registro ou retorno que não confere. */
export const faltaCancelamento = (d: Nota) => cancelada(d) && !xmlDoCancelamento(d);
