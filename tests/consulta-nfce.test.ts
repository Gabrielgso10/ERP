import { describe, expect, it } from "vitest";
import { avaliarConsulta, pedidoConsulta, type DocumentoConsulta } from "@/lib/fiscal/consulta";
import { digitoChave } from "@/lib/fiscal/emissor";

const cnpj = "11222333000181";
const base = "352612" + cnpj + "65001000000001112345678";
const vinculo = { tpAmb: "2" as const, chNFe: base + digitoChave(base) };
const doc: DocumentoConsulta = { ...vinculo, cnpj, protocoloAutorizacao: null, cancelamentoPendente: false };
const nProt = "135260000000001";
const infProt = { ...vinculo, nProt, cStat: "100" };
const autorizado = { ...vinculo, cUF: "35", cStat: "100", protNFe: { infProt } };
const identificacao = { ...vinculo, tpEvento: "110111", nSeqEvento: "1" };
const evento = { infEvento: { ...identificacao, CNPJ: cnpj, detEvento: { nProt } } };
const recebido = { ...identificacao, cStat: "135", nProt: "135260000000002" };
const proc = { evento, retEvento: { infEvento: recebido } };
const cancelado = { ...autorizado, cStat: "101", procEventoNFe: proc };

describe("consulta por chave sem transporte", () => {
  it("monta apenas os campos da consulta, sem credenciais", () => {
    expect(pedidoConsulta(doc)).toEqual({ ...vinculo, versao: "4.00", xServ: "CONSULTAR" });
    expect(pedidoConsulta({ ...doc, cnpj: "0".repeat(14) })).toBeNull();
    const outroModelo = base.replace(/65(?=0010)/, "55");
    expect(pedidoConsulta({ ...doc, chNFe: outroModelo + digitoChave(outroModelo) })).toBeNull();
    expect(pedidoConsulta({ ...doc, chNFe: base + ((Number(digitoChave(base)) + 1) % 10) })).toBeNull();
  });

  it("exige autorização vinculada e mantém cancelamento em curso", () => {
    expect(avaliarConsulta(doc, autorizado)).toEqual({ tipo: "autorizacao", protocolo: nProt });
    expect(avaliarConsulta({ ...doc, cancelamentoPendente: true }, autorizado).tipo).toBe("inconclusiva");
    expect(avaliarConsulta({ ...doc, protocoloAutorizacao: recebido.nProt }, autorizado).tipo).toBe("inconclusiva");
  });

  it("correlaciona a autorização, o pedido de cancelamento e o protocolo individual", () => {
    for (const procEventoNFe of [proc, [proc]]) {
      expect(avaliarConsulta({ ...doc, cancelamentoPendente: true, protocoloAutorizacao: nProt },
        { ...cancelado, procEventoNFe })).toEqual({
        tipo: "cancelamento", protocolo: nProt, protocoloEvento: recebido.nProt,
      });
    }
  });

  it.each(["204", "217", "539", "110", "101", "108"])("status %s isolado não resolve a pendência", (cStat) => {
    expect(avaliarConsulta(doc, { ...autorizado, cStat }).tipo).toBe("inconclusiva");
  });

  it("recusa divergências, formatos ambíguos e evidência contraditória", () => {
    const outro = base.slice(0, -1) + "9";
    const chaveAlheia = outro + digitoChave(outro);
    for (const resposta of [
      null, {}, { ...autorizado, chNFe: chaveAlheia }, { ...autorizado, tpAmb: "1" },
      { ...autorizado, cUF: "52" }, { ...autorizado, protNFe: undefined },
      { ...autorizado, procEventoNFe: proc }, { ...autorizado, retCancNFe: {} },
      { ...cancelado, procEventoNFe: [proc, proc] },
      { ...cancelado, procEventoNFe: { ...proc, evento: { infEvento: { ...evento.infEvento, detEvento: { nProt: recebido.nProt } } } } },
      ...[{ chNFe: chaveAlheia }, { nProt: "123" }, { tpAmb: "1" }, { cStat: "204" }].map((err) =>
        ({ ...autorizado, protNFe: { infProt: { ...infProt, ...err } } })),
      ...[{ chNFe: chaveAlheia }, { tpAmb: "1" }, { tpEvento: "110112" }, { nSeqEvento: "2" },
        { cStat: "136" }, { nProt }].map((err) =>
        ({ ...cancelado, procEventoNFe: { evento, retEvento: { infEvento: { ...recebido, ...err } } } })),
    ]) expect(avaliarConsulta(doc, resposta)).toEqual({ tipo: "inconclusiva" });
  });
});
