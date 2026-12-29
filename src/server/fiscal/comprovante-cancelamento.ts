import "server-only";
import { DOMParser } from "@xmldom/xmldom";
import { SignedXml } from "xml-crypto";
import type { Json } from "@/lib/fiscal/emissor";
import { PROTOCOLO_AUTORIZACAO, validDateTime, validText } from "@/lib/fiscal/xml-autorizado";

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

function ler(xml: string): Document {
  const falha = (m: string) => {
    throw new Error(m);
  };
  // Comentário, CDATA e DOCTYPE não têm lugar aqui e podem esconder conteúdo.
  if (xml.includes("<!")) falha("XML recusado");
  return new DOMParser({ errorHandler: { warning: falha, error: falha, fatalError: falha } }).parseFromString(xml.replace(/^\uFEFF/, ""), "text/xml") as unknown as Document;
}

const nosDe = (el: Element) => Array.from({ length: el.childNodes.length }, (_, i) => el.childNodes[i]);
const soTexto = (el: Element) => nosDe(el).every((n) => n.nodeType === 3);

/** Filhos do elemento. Texto solto entre eles é recusado. */
function filhos(el: Element): Element[] {
  const nos = nosDe(el);
  if (nos.some((n) => n.nodeType !== 1 && (n.nodeType !== 3 || n.nodeValue?.trim()))) throw new Error("Conteúdo inesperado");
  return nos.filter((n): n is Element => n.nodeType === 1);
}

type Regra = string | RegExp | ((v: string) => boolean);
/** Nome, regra e se é opcional, na ordem do esquema. */
type Campo = [nome: string, regra: Regra, opcional?: true];

/** Os elementos são exatamente os campos, na ordem, uma vez cada, no namespace da NF-e e só com texto. */
function confere(elementos: Element[], campos: Campo[]): boolean {
  let i = 0;
  for (const [nome, regra, opcional] of campos) {
    const el = elementos[i];
    if (el?.localName !== nome || el.namespaceURI !== NS) {
      if (opcional) continue;
      return false;
    }
    if (!soTexto(el)) return false;
    const v = el.textContent ?? "";
    if (!(typeof regra === "string" ? v === regra : regra instanceof RegExp ? regra.test(v) : regra(v))) return false;
    i++;
  }
  return i === elementos.length;
}

function unico(doc: Document, nome: string): Element {
  const achados = doc.getElementsByTagNameNS("*", nome);
  if (achados.length !== 1 || achados[0].namespaceURI !== NS || achados[0].prefix) throw new Error(`${nome} ausente, repetido ou fora do namespace`);
  return achados[0];
}

/** O trecho original, sem mudar um byte. Prefixo dependeria de declaração que ficou fora do trecho. */
function trecho(xml: string, nome: string): string {
  const achados = xml.match(new RegExp(`<${nome}[\\s>][\\s\\S]*?</${nome}>`, "g"));
  if (achados?.length !== 1 || /<\/?[\w.-]+:|\s(?!xmlns)[\w.-]+:[\w.-]+\s*=/.test(achados[0])) throw new Error(`${nome} fora do formato`);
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

/**
 * Comprovante do cancelamento (procEventoNFe): o evento assinado mais o registro da SEFAZ, como foram e
 * como vieram. Confere campo a campo com o esquema 1.00, com o pedido e com a assinatura do evento.
 *
 * Nunca lança. Se algo não conferir, devolve null: o cancelamento já confirmado vale do mesmo jeito, nada
 * é reenviado, e quem mostra a nota avisa que falta o arquivo.
 */
export function xmlCancelamento(troca: Troca | undefined, pedido: PedidoCancelamento): string | null {
  if (!troca) return null;
  try {
    return montar(troca, pedido);
  } catch {
    return null;
  }
}

function montar(troca: Troca, p: PedidoCancelamento): string | null {
  const enviado = ler(troca.enviado);
  const recebido = ler(troca.recebido);
  unico(enviado, "evento");
  const lote = unico(recebido, "retEvento").parentNode as Element;
  if (lote.localName !== "retEnvEvento" || lote.namespaceURI !== NS) return null;
  const lido = (nome: string) => filhos(lote).filter((e) => e.localName === nome).map((e) => e.textContent).join();
  if (lido("idLote") !== String(p.lote) || lido("cStat") !== "128" || lido("tpAmb") !== String(p.ambiente)) return null;

  const xml = `<?xml version="1.0" encoding="UTF-8"?><procEventoNFe versao="1.00" xmlns="${NS}">${trecho(troca.enviado, "evento")}${trecho(troca.recebido, "retEvento")}</procEventoNFe>`;
  const [evento, retorno, ...resto] = filhos(ler(xml).documentElement);
  if (resto.length || [evento, retorno].some((e) => e.namespaceURI !== NS || e.getAttribute("versao") !== "1.00")) return null;

  const id = `ID110111${p.chave}01`;
  const [infEvento, assinatura, ...sobra] = filhos(evento);
  const campos = filhos(infEvento);
  const detalhe = campos.pop();
  const eventoServe =
    !sobra.length &&
    infEvento.localName === "infEvento" &&
    infEvento.getAttribute("Id") === id &&
    assinatura?.localName === "Signature" &&
    assinatura.namespaceURI === DSIG &&
    confere(campos, [
      ["cOrgao", String(p.uf)], ["tpAmb", String(p.ambiente)], ["CNPJ", p.cnpj], ["chNFe", p.chave], ["dhEvento", validDateTime],
      ["tpEvento", "110111"], ["nSeqEvento", "1"], ["verEvento", "1.00"],
    ]) &&
    detalhe?.localName === "detEvento" &&
    detalhe.getAttribute("versao") === "1.00" &&
    confere(filhos(detalhe), [["descEvento", "Cancelamento"], ["nProt", p.autorizacao], ["xJust", p.motivo]]) &&
    assinaturaValida(xml, assinatura, id);
  if (!eventoServe) return null;

  const [infRetorno, assinaturaSefaz, ...sobraRetorno] = filhos(retorno);
  const idRetorno = infRetorno.getAttribute("Id");
  const retornoServe =
    !sobraRetorno.length &&
    infRetorno.localName === "infEvento" &&
    (!idRetorno || /^ID\d{15}$/.test(idRetorno)) &&
    (!assinaturaSefaz || (assinaturaSefaz.localName === "Signature" && assinaturaSefaz.namespaceURI === DSIG)) &&
    PROTOCOLO_AUTORIZACAO.test(p.protocolo) &&
    confere(filhos(infRetorno), [
      ["tpAmb", String(p.ambiente)], ["verAplic", (v) => validText(v, 20)], ["cOrgao", String(p.uf)], ["cStat", "135"], ["xMotivo", (v) => validText(v, 255)],
      ["chNFe", p.chave], ["tpEvento", "110111"], ["xEvento", (v) => v.length >= 5 && validText(v, 60), true], ["nSeqEvento", "1"],
      ["CNPJDest", /^(\d{14})?$/, true], ["CPFDest", /^\d{11}$/, true], ["emailDest", (v) => validText(v, 60), true],
      ["dhRegEvento", (v) => validDateTime(v) && /-0[1-4]:00$/.test(v)], ["nProt", p.protocolo],
    ]);
  return retornoServe ? xml : null;
}
