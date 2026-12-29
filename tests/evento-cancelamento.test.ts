/**
 * Evento de cancelamento completo (procEventoNFe) com a biblioteca de verdade: ela monta e assina o
 * evento; só o transporte é trocado por uma resposta sintética. Nada sai para a rede.
 */
import { spawnSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { DOMParser } from "@xmldom/xmldom";
import { SignedXml } from "xml-crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { NFCEWizard } from "@nfewizard/nfce";
import { protocoloCancelamento } from "@/lib/fiscal/cancelamento";
import type { Json } from "@/lib/fiscal/emissor";
import { cancelarComTroca, faltaCancelamento, xmlCancelamento, type Troca } from "@/lib/fiscal/evento-cancelamento";
import { selfSignedPfx } from "./support/certificado";

const CNPJ = "11222333000181";
const CHAVE = "35261211222333000181650010000000011123456780";
const NS = "http://www.portalfiscal.inf.br/nfe";
const pedido = { chave: CHAVE, ambiente: 2, autorizacao: "135260000000001", protocolo: "135260000000555" };
const dir = mkdtempSync(path.join(tmpdir(), "evento-"));
const retEvento =
  `<retEvento versao="1.00"><infEvento Id="ID135260000000555"><tpAmb>2</tpAmb><verAplic>SP_TESTE</verAplic><cOrgao>35</cOrgao><cStat>135</cStat>` +
  `<xMotivo>Evento registrado e vinculado a NF-e</xMotivo><chNFe>${CHAVE}</chNFe><tpEvento>110111</tpEvento><xEvento>Cancelamento registrado</xEvento>` +
  `<nSeqEvento>1</nSeqEvento><dhRegEvento>2026-12-10T12:10:05-03:00</dhRegEvento><nProt>135260000000555</nProt></infEvento></retEvento>`;
const evento = {
  idLote: 1,
  evento: [{
    cOrgao: 35, tpAmb: 2, CNPJ, chNFe: CHAVE, dhEvento: "2026-12-10T12:10:00-03:00", tpEvento: "110111", nSeqEvento: 1, verEvento: "1.00",
    detEvento: { descEvento: "Cancelamento", nProt: pedido.autorizacao, xJust: "Cliente desistiu da compra" },
  }],
};
let http: Json;
let w: Json;
let resposta: Json;
let troca: Troca;

beforeAll(async () => {
  w = new NFCEWizard() as unknown as Json;
  await w.NFE_LoadEnvironment({ config: {
    dfe: { pathCertificado: selfSignedPfx(CNPJ, "teste"), senhaCertificado: "teste", UF: "SP", CPFCNPJ: CNPJ },
    nfe: { ambiente: 2, versaoDF: "4.00", idCSC: 1, tokenCSC: "1".repeat(36) },
    lib: { connection: { timeout: 30000 }, useForSchemaValidation: "validateSchemaJsBased" },
  } });
  http = { post: async () => ({ data:
    `<soap:Envelope xmlns:soap="http://www.w3.org/2003/05/soap-envelope"><soap:Body><nfeResultMsg xmlns="${NS}/wsdl/NFeRecepcaoEvento4">` +
    `<retEnvEvento xmlns="${NS}" versao="1.00"><idLote>1</idLote><tpAmb>2</tpAmb><verAplic>SP_TESTE</verAplic><cOrgao>35</cOrgao><cStat>128</cStat>` +
    `<xMotivo>Lote de Evento Processado</xMotivo>${retEvento}</retEnvEvento></nfeResultMsg></soap:Body></soap:Envelope>` }) };
  w.axios = http;
  resposta = await cancelarComTroca(w, evento);
  troca = resposta.troca;
}, 30_000);
afterAll(() => rmSync(dir, { recursive: true, force: true }));

const semXmllint = spawnSync("xmllint", ["--version"]).status !== 0;

describe("XML do cancelamento da NFC-e", () => {
  it("guarda o que foi enviado e recebido sem mudar a resposta nem o transporte da biblioteca", () => {
    expect(protocoloCancelamento(resposta, { lote: 1, ambiente: 2, chave: CHAVE })).toBe(pedido.protocolo);
    expect(troca.enviado).toContain(`Id="ID110111${CHAVE}01"`);
    expect(troca.recebido).toContain(retEvento);
    expect(w.axios).toBe(http);
  });

  it("devolve o transporte da biblioteca também quando o envio falha", async () => {
    const quebrado = { post: async () => { throw new Error("timeout"); } };
    w.axios = quebrado;
    await expect(cancelarComTroca(w, evento)).rejects.toThrow(/timeout/);
    expect(w.axios).toBe(quebrado);
    w.axios = http;
  });

  it("junta o evento assinado e o retorno da SEFAZ, os dois sem mudar um byte", () => {
    const xml = xmlCancelamento(troca, pedido)!;
    const enviado = troca.enviado.match(/<evento[\s\S]*<\/evento>/)![0];
    expect(xml).toBe(`<?xml version="1.0" encoding="UTF-8"?><procEventoNFe versao="1.00" xmlns="${NS}">${enviado}${retEvento}</procEventoNFe>`);
  });

  it("a assinatura do evento continua válida, e acusa alteração", () => {
    const valida = (xml: string) => {
      const doc = new DOMParser().parseFromString(xml, "text/xml");
      const ds = "http://www.w3.org/2000/09/xmldsig#";
      const cert = doc.getElementsByTagNameNS(ds, "X509Certificate")[0].textContent!.replace(/\s/g, "").match(/.{1,64}/g)!.join("\n");
      const check = new SignedXml({ publicCert: `-----BEGIN CERTIFICATE-----\n${cert}\n-----END CERTIFICATE-----` });
      check.loadSignature(doc.getElementsByTagNameNS(ds, "Signature")[0] as unknown as Node);
      try {
        return check.checkSignature(xml);
      } catch {
        return false;
      }
    };
    const xml = xmlCancelamento(troca, pedido)!;
    expect(valida(xml)).toBe(true);
    expect(valida(xml.replace("Cliente desistiu", "Cliente trocou"))).toBe(false);
  });

  it.each<[string, Partial<typeof pedido>, ((t: Troca) => Troca)?]>([
    ["outra nota", { chave: "3".repeat(44) }],
    ["outro ambiente", { ambiente: 1 }],
    ["outro protocolo do evento", { protocolo: "135260000000999" }],
    ["outra autorização", { autorizacao: "135260000000002" }],
    ["evento recusado", {}, (t) => ({ ...t, recebido: t.recebido.replace("<cStat>135<", "<cStat>501<") })],
    ["dois retornos", {}, (t) => ({ ...t, recebido: t.recebido.replace(retEvento, retEvento + retEvento) })],
    ["sem retorno", {}, (t) => ({ ...t, recebido: "" })],
    ["evento sem assinatura", {}, (t) => ({ ...t, enviado: t.enviado.replace(/<Signature[\s\S]*<\/Signature>/, "") })],
  ])("não monta quando não confere: %s", (_caso, troco, mudar = (t: Troca) => t) => {
    expect(xmlCancelamento(mudar(troca), { ...pedido, ...troco })).toBeNull();
  });

  it("não monta sem o registro da troca", () => {
    expect(xmlCancelamento(undefined, pedido)).toBeNull();
  });

  it("diz quando falta o comprovante do cancelamento", () => {
    const nota = { kind: "nfce", status: "cancelado", environment: "producao", cancelEvent: { protocolo: "1" } as unknown };
    expect(faltaCancelamento(nota)).toBe(true);
    expect(faltaCancelamento({ ...nota, cancelEvent: null })).toBe(true);
    expect(faltaCancelamento({ ...nota, cancelEvent: { xml: "<procEventoNFe/>" } })).toBe(false);
    expect(faltaCancelamento({ ...nota, status: "autorizado" })).toBe(false);
    expect(faltaCancelamento({ ...nota, kind: "nfse" })).toBe(false);
    expect(faltaCancelamento({ ...nota, environment: "simulacao" })).toBe(false);
  });

  it.skipIf(semXmllint)("passa no esquema procEventoCancNFe 1.00", () => {
    const file = path.join(dir, "evento.xml");
    const xsd = path.resolve("node_modules/@nfewizard/shared/resources/schemas/procEventoCancNFe_v1.00.xsd");
    writeFileSync(file, xmlCancelamento(troca, pedido)!);
    const r = spawnSync("xmllint", ["--nonet", "--noout", "--schema", xsd, file], { encoding: "utf8" });
    expect(r.stderr).toMatch(/ validates\s*$/);
  });
});
