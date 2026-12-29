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
 * Se o protocolo estiver incompleto ou for de outra nota (chave ou resumo diferente), devolve só a
 * nota assinada: melhor sem protocolo do que com o errado.
 */
export function xmlAutorizado(assinado: string, prot: Json): string {
  const nota = assinado.replace(/^\s*<\?xml[^>]*\?>\s*/, "");
  const digest = nota.match(/<DigestValue>\s*([^<\s]+)\s*<\/DigestValue>/)?.[1];
  const serve =
    String(prot.cStat) === "100" &&
    FIELDS.every((f) => prot[f] !== undefined && prot[f] !== null && prot[f] !== "") &&
    prot.digVal === digest &&
    nota.includes(`Id="NFe${prot.chNFe}"`);
  if (!serve) return assinado;

  const codes = [prot.cMsg ?? []].flat();
  const alerts = [prot.xMsg ?? []].flat().map((msg, i) => tag("cMsg", codes[i] ?? "0") + tag("xMsg", msg));
  return (
    `<?xml version="1.0" encoding="UTF-8"?><nfeProc versao="4.00" xmlns="${NS}">${nota}<protNFe versao="4.00">` +
    `<infProt Id="ID${escapeText(prot.nProt)}">${FIELDS.map((f) => tag(f, prot[f])).join("")}${alerts.join("")}</infProt></protNFe></nfeProc>`
  );
}
