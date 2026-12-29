import type { Json } from "./emissor";

const NS = "http://www.portalfiscal.inf.br/nfe";
/** Ordem do esquema leiauteNFe 4.00 (TProtNFe). */
const FIELDS = ["tpAmb", "verAplic", "chNFe", "dhRecbto", "nProt", "digVal", "cStat", "xMotivo"] as const;

const escapeText = (v: unknown) => String(v).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
/** Protocolo no leiaute 4.00 (TProt): 15 ou 17 dígitos. */
export const PROTOCOLO_AUTORIZACAO = /^(\d{15}|\d{17})$/;
const ambienteDaNota = (xml: string) => xml.match(/<tpAmb>(\d)<\/tpAmb>/)?.[1];

/** TString do esquema: sem espaço nas pontas e só caracteres até ÿ. */
export const validText = (v: unknown, max: number) => String(v ?? "").length <= max && /^[!-ÿ]([ -ÿ]*[!-ÿ])?$/.test(String(v ?? ""));

/** TDateTimeUTC do esquema, com dia que existe no calendário. */
export function validDateTime(v: string) {
  const m = v.match(/^(20\d\d-\d\d-\d\d)T([01]\d|2[0-3]):[0-5]\d:[0-5]\d([+-](0\d|1[01]):00|\+12:00)$/);
  const day = m && new Date(`${m[1]}T00:00:00Z`);
  return !!day && !Number.isNaN(day.getTime()) && day.toISOString().startsWith(m[1]);
}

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
  const codes = [prot.cMsg ?? []].flat().map(String);
  const alerts = [prot.xMsg ?? []].flat().map(String);
  const serve =
    String(prot.cStat) === "100" &&
    PROTOCOLO_AUTORIZACAO.test(String(prot.nProt)) &&
    validDateTime(String(prot.dhRecbto)) &&
    validText(prot.verAplic, 20) &&
    validText(prot.xMotivo, 255) &&
    // Avisos vêm em pares de código e texto, no máximo cinco. Sem inventar o que faltar.
    alerts.length <= 5 &&
    codes.length === alerts.length &&
    codes.every((c) => /^\d{1,4}$/.test(c)) &&
    alerts.every((m) => validText(m, 255)) &&
    prot.digVal === digest &&
    ambienteDaNota(nota) === String(prot.tpAmb) &&
    nota.includes(`Id="NFe${prot.chNFe}"`);
  if (!serve) return assinado;

  const pairs = alerts.map((msg, i) => tag("cMsg", codes[i]) + tag("xMsg", msg));
  return (
    `<?xml version="1.0" encoding="UTF-8"?><nfeProc versao="4.00" xmlns="${NS}">${nota}<protNFe versao="4.00">` +
    `<infProt Id="ID${prot.nProt}">${FIELDS.map((f) => tag(f, prot[f])).join("")}${pairs.join("")}</infProt></protNFe></nfeProc>`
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
