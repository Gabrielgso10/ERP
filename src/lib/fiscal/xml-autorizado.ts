import type { Json } from "./emissor";

const NS = "http://www.portalfiscal.inf.br/nfe";
/** Ordem do esquema leiauteNFe 4.00 (TProtNFe). */
const FIELDS = ["tpAmb", "verAplic", "chNFe", "dhRecbto", "nProt", "digVal", "cStat", "xMotivo"] as const;

const escapeText = (v: unknown) => String(v).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
const tag = (name: string, v: unknown) => `<${name}>${escapeText(v)}</${name}>`;

/**
 * XML que vale para a contabilidade e para a guarda de 5 anos: a nota assinada mais o protocolo da
 * SEFAZ (nfeProc). A biblioteca devolve os dois separados. A nota entra como veio, porque mudar
 * qualquer byte dela invalida a assinatura.
 *
 * Se o protocolo estiver incompleto, fora do formato ou for de outra nota (chave, resumo ou ambiente
 * diferente), devolve só a nota assinada: melhor sem protocolo do que com o errado. Quem mostra ou
 * entrega o XML usa faltaProtocolo para avisar.
 */
export function xmlAutorizado(assinado: string, prot: Json): string {
  const nota = assinado.replace(/^\s*<\?xml[^>]*\?>\s*/, "");
  const digest = nota.match(/<DigestValue>\s*([^<\s]+)\s*<\/DigestValue>/)?.[1];
  const serve =
    String(prot.cStat) === "100" &&
    FIELDS.every((f) => prot[f] !== undefined && prot[f] !== null && prot[f] !== "") &&
    /^(\d{15}|\d{17})$/.test(String(prot.nProt)) &&
    /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}[+-]\d{2}:\d{2}$/.test(String(prot.dhRecbto)) &&
    prot.digVal === digest &&
    nota.match(/<tpAmb>(\d)<\/tpAmb>/)?.[1] === String(prot.tpAmb) &&
    nota.includes(`Id="NFe${prot.chNFe}"`);
  if (!serve) return assinado;

  const codes = [prot.cMsg ?? []].flat();
  const alerts = [prot.xMsg ?? []].flat().map((msg, i) => tag("cMsg", codes[i] ?? "0") + tag("xMsg", msg));
  return (
    `<?xml version="1.0" encoding="UTF-8"?><nfeProc versao="4.00" xmlns="${NS}">${nota}<protNFe versao="4.00">` +
    `<infProt Id="ID${escapeText(prot.nProt)}">${FIELDS.map((f) => tag(f, prot[f])).join("")}${alerts.join("")}</infProt></protNFe></nfeProc>`
  );
}

type NotaGuardada = { kind: string; status: string; environment: string; /** Basta o começo do XML. */ xml: string | null };

/**
 * NFC-e que a SEFAZ autorizou, mas cujo XML guardado não traz o protocolo: resposta incompleta, nota
 * anterior ao nfeProc ou conferida à mão. A autorização vale; o que falta é o arquivo.
 */
export function faltaProtocolo(d: NotaGuardada): boolean {
  if (d.kind !== "nfce" || d.environment === "simulacao") return false;
  return (d.status === "autorizado" || d.status === "cancelado") && !/<nfeProc[\s>]/.test(d.xml ?? "");
}

export const FALTA_PROTOCOLO =
  "O XML guardado está sem o protocolo da SEFAZ. A nota continua autorizada: não emita de novo. Baixe o XML completo no portal da SEFAZ e guarde por 5 anos.";

export function nomeArquivoXml(d: NotaGuardada, base: string): string {
  return `${base}${faltaProtocolo(d) ? "-sem-protocolo" : ""}.xml`;
}
