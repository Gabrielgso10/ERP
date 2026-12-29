import forge from "node-forge";
import { SignedXml } from "xml-crypto";

const NS = "http://www.portalfiscal.inf.br/nfe";
const C14N = "http://www.w3.org/TR/2001/REC-xml-c14n-20010315";
let par: { key: string; cert: string } | undefined;

function certificado() {
  if (par) return par;
  const keys = forge.pki.rsa.generateKeyPair(1024);
  const cert = forge.pki.createCertificate();
  cert.publicKey = keys.publicKey;
  cert.serialNumber = "01";
  cert.validity.notAfter = new Date(Date.now() + 86400_000);
  const nome = [{ name: "commonName", value: "EMPRESA TESTE LTDA" }];
  cert.setSubject(nome);
  cert.setIssuer(nome);
  cert.sign(keys.privateKey, forge.md.sha256.create());
  return (par = { key: forge.pki.privateKeyToPem(keys.privateKey), cert: forge.pki.certificateToPem(cert) });
}

/** Troca sintética de um cancelamento confirmado, com o evento assinado de verdade por um certificado de teste. */
export function trocaCancelamento(pedido: {
  idLote: number;
  evento: { cOrgao: number; tpAmb: number; CNPJ: string; chNFe: string; dhEvento: string; detEvento: { nProt: string; xJust: string } }[];
}, protocolo: string, dhRegEvento = "2026-12-10T12:10:05-03:00", hash: "sha1" | "sha256" = "sha1") {
  const e = pedido.evento[0];
  const { key, cert } = certificado();
  const sig = new SignedXml({ privateKey: key, publicCert: cert, canonicalizationAlgorithm: C14N, signatureAlgorithm: hash === "sha1" ? "http://www.w3.org/2000/09/xmldsig#rsa-sha1" : "http://www.w3.org/2001/04/xmldsig-more#rsa-sha256" });
  sig.addReference({
    xpath: "//*[local-name(.)='infEvento']",
    digestAlgorithm: hash === "sha1" ? "http://www.w3.org/2000/09/xmldsig#sha1" : "http://www.w3.org/2001/04/xmlenc#sha256",
    transforms: ["http://www.w3.org/2000/09/xmldsig#enveloped-signature", C14N],
  });
  sig.computeSignature(
    `<evento versao="1.00" xmlns="${NS}"><infEvento Id="ID110111${e.chNFe}01"><cOrgao>${e.cOrgao}</cOrgao><tpAmb>${e.tpAmb}</tpAmb><CNPJ>${e.CNPJ}</CNPJ>` +
    `<chNFe>${e.chNFe}</chNFe><dhEvento>${e.dhEvento}</dhEvento><tpEvento>110111</tpEvento><nSeqEvento>1</nSeqEvento><verEvento>1.00</verEvento>` +
    `<detEvento versao="1.00"><descEvento>Cancelamento</descEvento><nProt>${e.detEvento.nProt}</nProt><xJust>${e.detEvento.xJust.replace(/&/g, "&amp;")}</xJust></detEvento></infEvento></evento>`,
  );
  const lote = `<idLote>${pedido.idLote}</idLote>`;
  return {
    enviado: `<envEvento xmlns="${NS}" versao="1.00">${lote}${sig.getSignedXml()}</envEvento>`,
    recebido:
      `<retEnvEvento xmlns="${NS}" versao="1.00">${lote}<tpAmb>${e.tpAmb}</tpAmb><verAplic>TESTE</verAplic><cOrgao>${e.cOrgao}</cOrgao><cStat>128</cStat><xMotivo>Lote de Evento Processado</xMotivo>` +
      `<retEvento versao="1.00"><infEvento><tpAmb>${e.tpAmb}</tpAmb><verAplic>TESTE</verAplic><cOrgao>${e.cOrgao}</cOrgao><cStat>135</cStat><xMotivo>Evento registrado</xMotivo>` +
      `<chNFe>${e.chNFe}</chNFe><tpEvento>110111</tpEvento><nSeqEvento>1</nSeqEvento><dhRegEvento>${dhRegEvento}</dhRegEvento><nProt>${protocolo}</nProt></infEvento></retEvento></retEnvEvento>`,
  };
}

/** O cancel_event que o sistema grava para uma NFC-e de produção cancelada, com comprovante válido. */
export function cancelamentoGravado(chave: string, autorizacao: string, protocolo = "135260000000555") {
  const lote = Date.parse("2026-12-10T15:10:00.400Z");
  const motivo = "Cliente desistiu da compra";
  const { enviado, recebido } = trocaCancelamento({
    idLote: lote,
    evento: [{ cOrgao: Number(chave.slice(0, 2)), tpAmb: 1, CNPJ: chave.slice(6, 20), chNFe: chave, dhEvento: "2026-12-10T12:10:00-03:00", detEvento: { nProt: autorizacao, xJust: motivo } }],
  }, protocolo);
  const parte = (xml: string, nome: string) => xml.match(new RegExp(`<${nome} [\\s\\S]*</${nome}>`))![0];
  const xml = `<?xml version="1.0" encoding="UTF-8"?><procEventoNFe versao="1.00" xmlns="${NS}">${parte(enviado, "evento")}${parte(recebido, "retEvento")}</procEventoNFe>`;
  return { lote, ambiente: 1, chave, data: new Date(lote).toISOString(), motivo, protocolo, xml };
}
