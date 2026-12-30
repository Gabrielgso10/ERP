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
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { NFCEWizard } from "@nfewizard/nfce";
import { protocoloCancelamento } from "@/lib/fiscal/cancelamento";
import type { Json } from "@/lib/fiscal/emissor";
import { cancelarComTroca, estadoCancelamento, evidenciaCancelamento, xmlCancelamento, xmlDoCancelamento, type Troca } from "@/server/fiscal/comprovante-cancelamento";
import { selfSignedPfx } from "./support/certificado";
import { trocaCancelamento } from "./support/evento";

vi.mock("server-only", () => ({}));

const CNPJ = "11222333000181";
const CHAVE = "35261211222333000181650010000000011123456780";
const NS = "http://www.portalfiscal.inf.br/nfe";
const pedido = {
  lote: 1, uf: 35, ambiente: 2, cnpj: CNPJ, chave: CHAVE, autorizacao: "135260000000001", protocolo: "135260000000555", data: "2026-12-10T12:10:00-03:00", motivo: "Cliente desistiu do café & pão",
};
const dir = mkdtempSync(path.join(tmpdir(), "evento-"));
const retEvento =
  `<retEvento versao="1.00"><infEvento Id="ID135260000000555"><tpAmb>2</tpAmb><verAplic>SP_TESTE</verAplic><cOrgao>35</cOrgao><cStat>135</cStat>` +
  `<xMotivo>Evento registrado e vinculado a NF-e</xMotivo><chNFe>${CHAVE}</chNFe><tpEvento>110111</tpEvento><xEvento>Cancelamento registrado</xEvento>` +
  `<nSeqEvento>1</nSeqEvento><dhRegEvento>2026-12-10T12:10:05-03:00</dhRegEvento><nProt>135260000000555</nProt></infEvento></retEvento>`;
const evento = {
  idLote: 1,
  evento: [{
    cOrgao: 35, tpAmb: 2, CNPJ, chNFe: CHAVE, dhEvento: "2026-12-10T12:10:00-03:00", tpEvento: "110111", nSeqEvento: 1, verEvento: "1.00",
    detEvento: { descEvento: "Cancelamento", nProt: pedido.autorizacao, xJust: pedido.motivo },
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

  const recebido = (de: string | RegExp, para: string) => (t: Troca) => ({ ...t, recebido: t.recebido.replace(de, para) });
  const enviado = (de: string | RegExp, para: string) => (t: Troca) => ({ ...t, enviado: t.enviado.replace(de, para) });
  it.each<[string, Partial<typeof pedido>, ((t: Troca) => Troca)?]>([
    ["outra nota", { chave: "3".repeat(44) }],
    ["outro ambiente", { ambiente: 1 }],
    ["outro protocolo do evento", { protocolo: "135260000000999" }],
    ["outra autorização", { autorizacao: "135260000000002" }],
    ["outro lote", { lote: 2 }],
    ["outro emitente", { cnpj: "12345678000195" }],
    ["outra UF", { uf: 31 }],
    ["outra justificativa", { motivo: "Outra justificativa qualquer" }],
    ["evento recusado", {}, recebido("<cStat>135<", "<cStat>501<")],
    ["situação certa só em comentário", {}, recebido("<cStat>135</cStat>", "<cStat>501</cStat><!-- <cStat>135</cStat> -->")],
    ["retorno em CDATA", {}, recebido(retEvento, `<![CDATA[${retEvento}]]>`)],
    ["dois retornos", {}, recebido(retEvento, retEvento + retEvento)],
    ["campo repetido", {}, recebido("<nSeqEvento>1</nSeqEvento>", "<nSeqEvento>1</nSeqEvento><nSeqEvento>1</nSeqEvento>")],
    ["campo desconhecido", {}, recebido("<nSeqEvento>", "<outro>1</outro><nSeqEvento>")],
    ["sequência 2", {}, recebido("<nSeqEvento>1<", "<nSeqEvento>2<")],
    ["sem data do registro", {}, recebido(/<dhRegEvento>.*<\/dhRegEvento>/, "")],
    ["dia que não existe", {}, recebido("2026-12-10T12:10:05", "2026-02-31T12:10:05")],
    ["fuso fora do esquema", {}, recebido("12:10:05-03:00", "12:10:05+03:00")],
    ["sem motivo", {}, recebido(/<xMotivo>Evento[^<]*</, "<xMotivo><")],
    ["sem versão", {}, recebido('<retEvento versao="1.00">', "<retEvento>")],
    ["namespace do retorno", {}, recebido('<retEvento versao="1.00">', '<retEvento xmlns="urn:outra" versao="1.00">')],
    ["namespace herdado do lote", {}, recebido(`<retEnvEvento xmlns="${NS}"`, '<retEnvEvento xmlns="urn:outra"')],
    ["prefixo no retorno", {}, (t) => ({ ...t, recebido: t.recebido.replace(/<(\/?)(retEvento)/g, "<$1n:$2").replace("<n:retEvento", `<n:retEvento xmlns:n="${NS}"`) })],
    ["lote não processado", {}, recebido("<cStat>128<", "<cStat>215<")],
    ["XML quebrado", {}, recebido("</retEnvEvento>", "")],
    ["sem retorno", {}, (t) => ({ ...t, recebido: "" })],
    ["evento sem assinatura", {}, enviado(/<Signature[\s\S]*<\/Signature>/, "")],
    ["evento alterado depois de assinado", {}, enviado("2026-12-10T12:10:00", "2026-12-10T12:11:00")],
    ["outra data do pedido", { data: "2026-12-10T12:10:01-03:00" }],
    // Partes que a assinatura do evento não cobre: só o esquema acusa.
    ["atributo a mais no evento", {}, enviado("<evento ", '<evento outro="1" ')],
    ["elemento a mais no certificado", {}, enviado("<X509Certificate>", "<X509SubjectName>CN=X</X509SubjectName><X509Certificate>")],
    ["objeto a mais na assinatura", {}, enviado("</KeyInfo>", "</KeyInfo><Object/>")],
    ["atributo a mais no KeyInfo", {}, enviado("<KeyInfo>", '<KeyInfo outro="1">')],
    ["atributo a mais no retorno", {}, recebido('<retEvento versao="1.00">', '<retEvento versao="1.00" outro="1">')],
    ["atributo a mais em campo do retorno", {}, recebido("<cStat>135<", '<cStat outro="1">135<')],
    ["atributo a mais no infEvento do retorno", {}, recebido('<infEvento Id="ID135260000000555">', '<infEvento Id="ID135260000000555" outro="1">')],
    ["Id vazio no retorno", {}, recebido('Id="ID135260000000555"', 'Id=""')],
    ["assinatura vazia no retorno", {}, recebido("</infEvento></retEvento>", '</infEvento><Signature xmlns="http://www.w3.org/2000/09/xmldsig#"/></retEvento>')],
    ["algoritmo fora do esquema, com assinatura correta", {}, () => trocaCancelamento(evento, pedido.protocolo, undefined, "sha256")],
    ["assinatura de outro conteúdo", {}, enviado(/<SignatureValue>..../, "<SignatureValue>AAAA")],
  ])("não monta quando não confere: %s", (_caso, troco, mudar = (t: Troca) => t) => {
    const alterada = mudar(troca);
    if (mudar !== undefined && Object.keys(troco).length === 0) expect(alterada).not.toEqual(troca);
    expect(xmlCancelamento(alterada, { ...pedido, ...troco })).toBeNull();
  });

  it("dois clientes ao mesmo tempo não misturam a troca", async () => {
    const outro = Object.assign(Object.create(Object.getPrototypeOf(w)), w) as Json;
    const respostaDe = (marca: string, ms: number) => ({ post: async (...a: unknown[]) => {
      await new Promise((r) => setTimeout(r, ms));
      const r = await http.post(...a);
      return { data: r.data.replace("SP_TESTE", marca) };
    } });
    w.axios = respostaDe("LENTO", 60);
    outro.axios = respostaDe("RAPIDO", 5);
    const [a, b] = await Promise.all([cancelarComTroca(w, evento), cancelarComTroca(outro, evento)]);
    w.axios = http;
    expect(a.troca.recebido).toContain("LENTO");
    expect(b.troca.recebido).toContain("RAPIDO");
    expect(a.troca.recebido).not.toContain("RAPIDO");
  });

  it("não monta sem o registro da troca", () => {
    expect(xmlCancelamento(undefined, pedido)).toBeNull();
    expect(evidenciaCancelamento(undefined, pedido)).toEqual({});
    expect(evidenciaCancelamento(troca, { ...pedido, lote: pedido.lote + 1 })).toEqual({ naoComprovado: { retido: false } });
  });

  it("só conta como guardado o comprovante completo desta nota", () => {
    const xml = xmlCancelamento(troca, pedido);
    const gravado = { lote: pedido.lote, data: "2026-12-10T15:10:00.400Z", motivo: pedido.motivo, protocolo: pedido.protocolo };
    const nota = {
      kind: "nfce", status: "cancelado", environment: "homologacao" as "homologacao" | "producao" | "simulacao", accessKey: CHAVE as string | null,
      protocol: pedido.autorizacao as string | null, cancelEvent: { ...gravado, xml } as unknown,
    };
    expect(estadoCancelamento(nota)).toBe("completo");
    expect(estadoCancelamento({ ...nota, cancelEvent: null })).toBe("ausente");
    expect(estadoCancelamento({ ...nota, cancelEvent: { naoComprovado: true } })).toBe("nao_comprovado");
    expect(xmlDoCancelamento(nota)).toBe(xml);
    for (const cancelEvent of [null, { protocolo: "1" }, { xml: "" }, { xml: 1 }, { xml: { a: 1 } }, { ...gravado, xml: "<procEventoNFe/>" }, { ...gravado, xml: xml!.replace('<evento ', '<evento outro="1" ') },
      { ...gravado, xml: xml!.replace("<nSeqEvento>1</nSeqEvento><dhReg", "<dhReg") }, { ...gravado, motivo: "Outra justificativa qualquer", xml }, { xml }]) {
      expect(xmlDoCancelamento({ ...nota, cancelEvent })).toBeNull();
      expect(estadoCancelamento({ ...nota, cancelEvent })).not.toBe("completo");
    }
    expect(estadoCancelamento({ ...nota, accessKey: "3".repeat(44) })).toBe("nao_comprovado");
    expect(estadoCancelamento({ ...nota, protocol: "135260000000002" })).toBe("nao_comprovado");
    expect(estadoCancelamento({ ...nota, environment: "producao" })).toBe("nao_comprovado");
    for (const outra of [{ status: "autorizado" }, { kind: "nfse" }, { environment: "simulacao" as const }]) {
      expect(xmlDoCancelamento({ ...nota, ...outra })).toBeNull();
      expect(estadoCancelamento({ ...nota, ...outra })).toBeNull();
    }
  });

  it.skipIf(semXmllint)("o que passa na conferência passa no esquema procEventoCancNFe 1.00", () => {
    const file = path.join(dir, "evento.xml");
    const xsd = path.resolve("node_modules/@nfewizard/shared/resources/schemas/procEventoCancNFe_v1.00.xsd");
    const variacoes: ((t: Troca) => Troca)[] = [
      (t) => t,
      recebido("<xEvento>Cancelamento registrado</xEvento>", ""),
      recebido(' Id="ID135260000000555"', ""),
      recebido("<dhRegEvento>", "<CNPJDest></CNPJDest><emailDest>a@b.c</emailDest><dhRegEvento>"),
    ];
    for (const mudar of variacoes) {
      const xml = xmlCancelamento(mudar(troca), pedido);
      expect(xml).not.toBeNull();
      writeFileSync(file, xml!);
      const r = spawnSync("xmllint", ["--nonet", "--noout", "--schema", xsd, file], { encoding: "utf8" });
      expect(r.stderr).toMatch(/ validates\s*$/);
    }
  });
});
