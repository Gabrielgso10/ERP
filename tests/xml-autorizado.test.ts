/**
 * XML autorizado completo (nfeProc) com a biblioteca de verdade: monta, assina e lê a resposta.
 * Só a chamada à SEFAZ é trocada por uma resposta sintética; nada sai para a rede.
 */
import { spawnSync } from "node:child_process";
import { mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { SignedXml } from "xml-crypto";
import { DOMParser } from "@xmldom/xmldom";
import { NFCEAutorizacaoService, NFCEWizard } from "@nfewizard/nfce";
import { montarNfce, paraContingenciaOffline, type Json } from "@/lib/fiscal/emissor";
import { qrCodeFromXml } from "@/lib/fiscal/venda";
import { faltaProtocolo, nomeArquivoXml, xmlAutorizado } from "@/lib/fiscal/xml-autorizado";
import { selfSignedPfx } from "./support/certificado";

vi.mock("server-only", () => ({}));

const CNPJ = "11222333000181";
const PROTOCOLO = "135260000000001";
const NS = "http://www.portalfiscal.inf.br/nfe";
const dir = mkdtempSync(path.join(tmpdir(), "nfeproc-"));
let assinado = "";
let prot: Json;

async function emissor(assinaturaSefaz = "") {
  const emitente = {
    cnpj: CNPJ, razaoSocial: "PADARIA TESTE LTDA", inscricaoEstadual: "123456789012", crt: 1 as const, codigoMunicipioIbge: "3550308",
    endereco: { logradouro: "RUA A", numero: "10", bairro: "CENTRO", municipio: "SAO PAULO", uf: "SP", cep: "01001000" },
  };
  const payload = montarNfce({
    referencia: "sintetica", emitente,
    itens: [{ codigo: "P", descricao: "PÃO & CAFÉ", unidade: "UN", quantidade: 1, valorUnitarioCentavos: 1000, ncm: "19059090" }],
    pagamentos: [{ forma: "01", valorCentavos: 1000 }],
  }, { emitente, ambiente: "homologacao", serie: "1", numero: 1, codigoNumerico: "12345678", dataEmissao: new Date("2026-12-10T15:00:00Z") });
  const w = new NFCEWizard();
  await w.NFE_LoadEnvironment({ config: {
    dfe: { pathCertificado: selfSignedPfx(CNPJ, "teste"), senhaCertificado: "teste", UF: "SP", CPFCNPJ: CNPJ, armazenarXMLAutorizacao: true, pathXMLAutorizacao: dir },
    nfe: { ambiente: 2, versaoDF: "4.00", idCSC: 1, tokenCSC: "1".repeat(36) },
    lib: { connection: { timeout: 30000 }, useForSchemaValidation: "validateSchemaJsBased" },
  } } as never);
  const lib = w as unknown as Json;
  const Service = NFCEAutorizacaoService as unknown as new (...args: unknown[]) => Json;
  const service = new Service(lib.environment, lib.utility, lib.xmlBuilder, {}, lib.saveFiles, lib.gerarConsulta);
  service.callWebService = async (soap: string) => {
    const chave = soap.match(/Id="NFe(\d{44})"/)![1];
    const digest = soap.match(/<DigestValue>([^<]+)</)![1];
    return { data:
      `<soap:Envelope xmlns:soap="http://www.w3.org/2003/05/soap-envelope"><soap:Body><nfeResultMsg xmlns="${NS}/wsdl/NFeAutorizacao4">` +
      `<retEnviNFe xmlns="${NS}" versao="4.00"><tpAmb>2</tpAmb><verAplic>SP_TESTE</verAplic><cStat>104</cStat><xMotivo>Lote processado</xMotivo>` +
      `<cUF>35</cUF><dhRecbto>2026-12-10T12:00:05-03:00</dhRecbto><protNFe versao="4.00"><infProt><tpAmb>2</tpAmb><verAplic>SP_TESTE</verAplic>` +
      `<chNFe>${chave}</chNFe><dhRecbto>2026-12-10T12:00:05-03:00</dhRecbto><nProt>${PROTOCOLO}</nProt><digVal>${digest}</digVal>` +
      `<cStat>100</cStat><xMotivo>Autorizado o uso da NF-e</xMotivo></infProt>${assinaturaSefaz}</protNFe></retEnviNFe></nfeResultMsg></soap:Body></soap:Envelope>` };
  };
  return { service, payload };
}

async function autorizar(assinaturaSefaz?: string) {
  const { service, payload } = await emissor(assinaturaSefaz);
  return (await service.Exec(payload)).xmls[0] as Json;
}

beforeAll(async () => {
  const item = await autorizar();
  assinado = item.xmlAssinado;
  prot = item.protNFe.infProt;
}, 30_000);
afterAll(() => rmSync(dir, { recursive: true, force: true }));

function validaXsd(xml: string) {
  const file = path.join(dir, "proc-xsd.xml");
  writeFileSync(file, xml);
  const xsd = path.resolve("node_modules/@nfewizard/shared/resources/schemas/procNFe_v4.00.xsd");
  return spawnSync("xmllint", ["--nonet", "--noout", "--schema", xsd, file], { encoding: "utf8" });
}
const semXmllint = spawnSync("xmllint", ["--version"]).status !== 0;

describe("XML autorizado da NFC-e", () => {
  it("junta a nota assinada, sem mudar um byte, e o protocolo", () => {
    const xml = xmlAutorizado(assinado, prot);
    expect(assinado).toMatch(/^<NFe[\s\S]*<\/NFe>$/);
    expect(xml.startsWith(`<?xml version="1.0" encoding="UTF-8"?><nfeProc versao="4.00" xmlns="${NS}">${assinado}<protNFe versao="4.00">`)).toBe(true);
    expect(xml).toContain(`<nProt>${PROTOCOLO}</nProt>`);
    expect(xml.endsWith("</protNFe></nfeProc>")).toBe(true);
    expect(qrCodeFromXml(xml)).toBe(qrCodeFromXml(assinado));
  });

  it("traz o mesmo protocolo que o arquivo gravado pela biblioteca", () => {
    const file = readdirSync(dir).find((f) => f.endsWith(".xml") && f.includes(prot.chNFe))!;
    const campos = (xml: string) => [...xml.slice(xml.indexOf("<protNFe")).matchAll(/<(\w+)>([^<]*)<\/\1>/g)].map((m) => [m[1], m[2]]);
    const gravado = readFileSync(path.join(dir, file), "utf8");
    expect(campos(gravado)).toHaveLength(8);
    expect(campos(xmlAutorizado(assinado, prot))).toEqual(campos(gravado));
  });

  it("se a SEFAZ assinar o protocolo, a assinatura fica no arquivo da biblioteca, separado por chave", async () => {
    const item = await autorizar('<Signature xmlns="http://www.w3.org/2000/09/xmldsig#"><SignedInfo><Reference URI="#ID1"/></SignedInfo><SignatureValue>c2ludGV0aWNh</SignatureValue></Signature>');
    const file = readdirSync(dir).find((f) => f.endsWith(".xml") && f.includes(prot.chNFe))!;
    const gravado = readFileSync(path.join(dir, file), "utf8");
    expect(gravado.slice(gravado.indexOf("<protNFe"))).toMatch(/<Reference URI="#ID1"\/>[\s\S]*<SignatureValue>c2ludGV0aWNh</);
    expect(xmlAutorizado(item.xmlAssinado, item.protNFe.infProt)).toContain("<nfeProc ");
  }, 30_000);

  it("leva os avisos da SEFAZ em pares e escapa o texto", () => {
    const xml = xmlAutorizado(assinado, { ...prot, xMotivo: "Autorizado & <ok>", cMsg: ["1", "2"], xMsg: ["Um", "Dois"] });
    expect(xml).toContain("<xMotivo>Autorizado &amp; &lt;ok&gt;</xMotivo><cMsg>1</cMsg><xMsg>Um</xMsg><cMsg>2</cMsg><xMsg>Dois</xMsg></infProt>");
  });

  it.each([
    ["resumo de outra nota", { digVal: "AAAAAAAAAAAAAAAAAAAAAAAAAAA=" }],
    ["sem resumo", { digVal: undefined }],
    ["chave de outra nota", { chNFe: "3".repeat(44) }],
    ["sem protocolo", { nProt: undefined }],
    ["sem data", { dhRecbto: undefined }],
    ["não autorizada", { cStat: "204" }],
    ["protocolo de outro ambiente", { tpAmb: "1" }],
    ["protocolo fora do formato", { nProt: "123" }],
    ["data fora do formato", { dhRecbto: "10/12/2026" }],
    ["dia que não existe", { dhRecbto: "2026-02-30T12:00:05-03:00" }],
    ["hora que não existe", { dhRecbto: "2026-12-10T24:00:05-03:00" }],
    ["fuso fora do esquema", { dhRecbto: "2026-12-10T12:00:05-03:30" }],
    ["motivo vazio", { xMotivo: " " }],
    ["motivo longo demais", { xMotivo: "a".repeat(256) }],
    ["aplicativo longo demais", { verAplic: "a".repeat(21) }],
    ["mais de cinco avisos", { cMsg: Array(6).fill("1"), xMsg: Array(6).fill("Aviso") }],
    ["aviso sem código", { xMsg: "Aviso" }],
    ["código sem aviso", { cMsg: "1" }],
    ["código de aviso fora do formato", { cMsg: "A1", xMsg: "Aviso" }],
  ])("mantém só a nota assinada quando o protocolo não serve: %s", (_caso, troca) => {
    expect(xmlAutorizado(assinado, { ...prot, ...troca })).toBe(assinado);
  });

  it("a contingência retransmitida pela biblioteca conserva o resumo da nota original", async () => {
    const { contingencyPayloadFromXml } = await import("@/server/fiscal/clients");
    const { service, payload } = await emissor();
    const original = (await service.Exec(paraContingenciaOffline(payload, new Date("2026-12-10T15:05:00Z")))).xmls[0].xmlAssinado as string;
    const item = (await service.ExecTransmitirContingencia(await contingencyPayloadFromXml(original))).xmls[0] as Json;
    expect(xmlAutorizado(original, item.protNFe.infProt)).toContain(`${original}<protNFe`);
  }, 30_000);

  it("mantém válida a assinatura da nota dentro do pacote, e acusa alteração", () => {
    const valida = (xml: string) => {
      const doc = new DOMParser().parseFromString(xml, "text/xml");
      const signature = doc.getElementsByTagNameNS("http://www.w3.org/2000/09/xmldsig#", "Signature")[0];
      const cert = doc.getElementsByTagNameNS("http://www.w3.org/2000/09/xmldsig#", "X509Certificate")[0].textContent!;
      const check = new SignedXml({ publicCert: `-----BEGIN CERTIFICATE-----\n${cert.replace(/\s/g, "").match(/.{1,64}/g)!.join("\n")}\n-----END CERTIFICATE-----` });
      check.loadSignature(signature as unknown as Node);
      try {
        return check.checkSignature(xml);
      } catch {
        return false;
      }
    };
    const xml = xmlAutorizado(assinado, prot);
    expect(valida(assinado)).toBe(true);
    expect(valida(xml)).toBe(true);
    expect(valida(xml.replace("<nNF>1</nNF>", "<nNF>2</nNF>"))).toBe(false);
  });

  it("diz quando falta o protocolo, inclusive em nota antiga ou conferida à mão", () => {
    const nota = { kind: "nfce", status: "autorizado", environment: "producao", xml: assinado as string | null };
    expect(faltaProtocolo(nota)).toBe(true);
    expect(faltaProtocolo({ ...nota, status: "cancelado" })).toBe(true);
    expect(faltaProtocolo({ ...nota, xml: null })).toBe(true);
    expect(faltaProtocolo({ ...nota, xml: xmlAutorizado(assinado, prot) })).toBe(false);
    expect(faltaProtocolo({ ...nota, status: "contingencia" })).toBe(false);
    expect(faltaProtocolo({ ...nota, kind: "nfse" })).toBe(false);
    expect(faltaProtocolo({ ...nota, status: "cancelado", environment: "simulacao" })).toBe(false);
  });

  it("o nome do arquivo baixado avisa que falta o protocolo", () => {
    const nota = { kind: "nfce", status: "autorizado", environment: "producao", xml: assinado };
    expect(nomeArquivoXml(nota, "123")).toBe("123-sem-protocolo.xml");
    expect(nomeArquivoXml({ ...nota, xml: xmlAutorizado(assinado, prot) }, "123")).toBe("123.xml");
  });

  it.skipIf(semXmllint)("passa no esquema procNFe 4.00, com e sem avisos", () => {
    for (const p of [prot, { ...prot, cMsg: "1", xMsg: "Aviso" }, { ...prot, cMsg: ["1", "2", "3"], xMsg: ["Um", "Dois", "Três"] },
      { ...prot, cMsg: Array(5).fill("1234"), xMsg: Array(5).fill("Aviso") }, { ...prot, nProt: "13526000000000123" }, { ...prot, dhRecbto: "2028-02-29T23:59:59-03:00" }]) {
      const r = validaXsd(xmlAutorizado(assinado, p));
      expect(r.stderr).toMatch(/ validates\s*$/);
      expect(r.status).toBe(0);
    }
    expect(validaXsd(xmlAutorizado(assinado, prot).replace(/<nProt>.*<\/nProt>/, "<nProt>1</nProt>")).status).not.toBe(0);
  });
});
