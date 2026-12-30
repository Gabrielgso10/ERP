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

/** Esquema de cancelamento da biblioteca. Os tipos comuns diferem do pacote SVRS. */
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

// Interseção com Evento_Canc_PL_v1.01 da SVRS (TChNFe e TProt).
// A confirmação do evento é independente da possibilidade de distribuir o arquivo.
const chaveEvento = /^(?:1[1-7]|2[1-9]|3[1235]|4[1-3]|5[0-3])(?:0[6-9]|[1-9]\d)(?:0[1-9]|1[0-2])\d{38}$/;
const protocoloEvento = /^\d{15}$/;

const LIMITE_RETENCAO = 64 * 1024;
type Evidencia =
  | { xml?: string; naoComprovado?: never }
  | { xml?: never; naoComprovado: { retido: false } | { retido: true; evento: string; retorno: string } };

function confere(xml: string, p: PedidoCancelamento): "completo" | "divergente" | false {
  const raiz = ler(xml).documentElement;
  if (raiz.localName !== "procEventoNFe" || PREFIXO.test(xml) || !cumpreEsquema(xml)) return false;
  const [evento, retorno] = filhos(raiz);
  const [infEvento, assinatura] = filhos(evento);
  const [infRetorno] = filhos(retorno);
  const id = `ID110111${p.chave}01`;
  const comum = { cOrgao: String(p.uf), tpAmb: String(p.ambiente), chNFe: p.chave, tpEvento: "110111", nSeqEvento: "1" };
  const vinculado = (
    infEvento.getAttribute("Id") === id &&
    coincide(infEvento, { ...comum, CNPJ: p.cnpj, dhEvento: p.data }) &&
    coincide(filhos(infEvento).at(-1)!, { nProt: p.autorizacao, xJust: p.motivo }) &&
    coincide(infRetorno, { ...comum, cStat: "135", nProt: p.protocolo }) &&
    assinaturaValida(xml, assinatura, id)
  );
  if (!vinculado) return false;
  // O Id do retorno é opcional. Se informado, deve identificar o protocolo deste evento.
  return chaveEvento.test(p.chave) && protocoloEvento.test(p.autorizacao) && protocoloEvento.test(p.protocolo) &&
    (!infRetorno.hasAttribute("Id") || infRetorno.getAttribute("Id") === `ID${p.protocolo}`)
    ? "completo" : "divergente";
}

/** Não guarda envelopes, erros ou trechos sem vínculo verificável com a nota.
 * Uma divergência documental nunca desfaz uma confirmação nem libera reenvio. */
export function evidenciaCancelamento(troca: Troca | undefined, pedido: PedidoCancelamento): Evidencia {
  if (!troca || (!troca.enviado && !troca.recebido)) return {};
  const recusado = { naoComprovado: { retido: false } } as const;
  try {
    const envio = unico(ler(troca.enviado), "evento").parentNode as Element;
    if (envio.localName !== "envEvento" || envio.namespaceURI !== NS || !coincide(envio, { idLote: String(pedido.lote) })) return recusado;
    const lote = unico(ler(troca.recebido), "retEvento").parentNode as Element;
    if (lote.localName !== "retEnvEvento" || lote.namespaceURI !== NS) return recusado;
    if (!coincide(lote, { idLote: String(pedido.lote), cStat: "128", tpAmb: String(pedido.ambiente) })) return recusado;
    const evento = trecho(troca.enviado, "evento");
    const retorno = trecho(troca.recebido, "retEvento");
    const xml = `<?xml version="1.0" encoding="UTF-8"?><procEventoNFe versao="1.00" xmlns="${NS}">${evento}${retorno}</procEventoNFe>`;
    const estado = confere(xml, pedido);
    if (estado === "completo") return { xml };
    // Só os dois trechos originais vinculados pelo pedido, pela assinatura e pelo protocolo.
    // A confirmação por si só não identifica com segurança o conteúdo bruto recebido.
    if (estado === "divergente" && Buffer.byteLength(evento) + Buffer.byteLength(retorno) <= LIMITE_RETENCAO) {
      return { naoComprovado: { retido: true, evento, retorno } };
    }
    return recusado;
  } catch {
    return recusado;
  }
}

export function xmlCancelamento(troca: Troca | undefined, pedido: PedidoCancelamento): string | null {
  return evidenciaCancelamento(troca, pedido).xml ?? null;
}

type Nota = { kind: string; status: string; environment: "homologacao" | "producao" | "simulacao"; accessKey: string | null; protocol: string | null; cancelEvent: unknown };

const cancelada = (d: Nota) => d.kind === "nfce" && d.status === "cancelado" && d.environment !== "simulacao";

/**
 * O comprovante guardado desta nota, ou null. Tela, download, planilha e ZIP usam esta mesma resposta. É a
 * conferência completa outra vez, contra o pedido gravado com a nota: só sai arquivo válido.
 */
export function xmlDoCancelamento(d: Nota): string | null {
  const e = d.cancelEvent as { xml?: unknown; naoComprovado?: unknown; lote: number; data: string; motivo: string; protocolo: string } | null;
  if (!cancelada(d) || e?.naoComprovado !== undefined || typeof e?.xml !== "string" || !d.accessKey || !d.protocol) return null;
  try {
    const pedido = {
      lote: e.lote, uf: Number(d.accessKey.slice(0, 2)), ambiente: AMBIENTE[d.environment as "homologacao" | "producao"], cnpj: d.accessKey.slice(6, 20), chave: d.accessKey,
      autorizacao: d.protocol, protocolo: e.protocolo, data: dataHoraBrasilia(new Date(e.data)), motivo: e.motivo,
    };
    return confere(e.xml, pedido) === "completo" ? e.xml : null;
  } catch {
    return null;
  }
}

/** Único dado sobre o evento que deve seguir para a interface. */
export function estadoCancelamento(d: Nota) {
  if (!cancelada(d)) return null;
  if (xmlDoCancelamento(d)) return "completo";
  const e = d.cancelEvent as { xml?: unknown; naoComprovado?: unknown } | null;
  return e?.naoComprovado || (typeof e?.xml === "string" && e.xml.trim()) ? "nao_comprovado" : "ausente";
}
