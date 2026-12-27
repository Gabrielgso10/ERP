import { readFileSync } from "node:fs";
import { describe, expect, it, vi } from "vitest";
import { consultarLocal } from "@/server/fiscal/consulta-local";

vi.mock("server-only", () => ({}));
const xml = readFileSync(new URL("./fixtures/consulta-sp.xml", import.meta.url), "utf8");
const pedido = readFileSync(new URL("./fixtures/pedido-consulta-sp.xml", import.meta.url), "utf8").trim();
const doc = {
  tpAmb: "2" as const, cnpj: "11222333000181", chNFe: "35261211222333000181650010000000011123456780",
  protocoloAutorizacao: null, cancelamentoPendente: false,
};
const resposta = (corpo: string) => async () => ({ status: 200, corpo });

describe("contrato SOAP de consulta sem rede", () => {
  it("fica inativo por padrão e recusa produção, chave inválida e outro emitente", async () => {
    expect((await consultarLocal(doc)).auditoria.motivo).toBe("inativa");
    const enviar = vi.fn(resposta(xml));
    for (const entrada of [{ tpAmb: "1" as const }, { chNFe: doc.chNFe + "<" }, { cnpj: "0".repeat(14) }]) {
      expect((await consultarLocal({ ...doc, ...entrada }, enviar)).auditoria.motivo).toBe("fora_do_escopo");
    }
    expect(enviar).not.toHaveBeenCalled();
  });

  it("monta SOAP 1.2 e retorna evidência sem gravar protocolo ou chave na auditoria", async () => {
    const resultado = await consultarLocal(doc, async ({ corpo, contentType }) => {
      expect(contentType).toContain("NFeConsultaProtocolo4/nfeConsultaNF");
      expect(corpo).toBe(pedido);
      return { status: 200, corpo: xml };
    });
    expect(resultado.evidencia).toEqual({ tipo: "autorizacao", protocolo: "135260000000001" });
    expect(resultado.auditoria).toEqual({ motivo: "evidencia", oficial: false, instante: expect.any(String) });
    expect((await consultarLocal({ ...doc, cancelamentoPendente: true }, resposta(xml))).evidencia.tipo).toBe("inconclusiva");
  });

  it.each(["204", "217", "539", "101"])("não conclui por %s", async (codigo) => {
    const resultado = await consultarLocal(doc, resposta(xml.replace("<cStat>100", "<cStat>" + codigo)));
    expect(resultado.evidencia).toEqual({ tipo: "inconclusiva" });
  });

  it("recusa divergências, mensagens ambíguas, entidades e estrutura inválida", async () => {
    for (const invalido of [
      xml.replace("<tpAmb>2", "<tpAmb>1"),
      xml.replace("<tpAmb>", '<tpAmb xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance" xsi:nil="true">'),
      xml.replace("2026-12-27T10:00:00-03:00", "inválido"),
      xml.replace("<cUF>35</cUF>", ""),
      xml.replace("TESTE", "<x>inválido</x>"),
      xml.replace(doc.chNFe, "9".repeat(44)),
      xml.replace("<nProt>", "<nProt>135260000000888</nProt><nProt>"),
      xml.replace("<nProt>", "<nProt xmlns='urn:outra'>"),
      xml.replace("</retConsSitNFe>", "<procEventoNFe/></retConsSitNFe>"),
      xml.replace("</s:Body>", "<s:Fault/></s:Body>"),
      xml.replace("NFeConsultaProtocolo4", "Outro"),
      xml.replace('versao="4.00"', 'versao="3.10"'),
      xml.replace("<s:Envelope", '<!DOCTYPE x [<!ENTITY e SYSTEM "urn:ignorar">]><s:Envelope'),
      xml.replace("TESTE", "&externa;"),
      xml.slice(0, -16), xml.repeat(60),
    ]) expect((await consultarLocal(doc, resposta(invalido))).evidencia.tipo).toBe("inconclusiva");
  });

  it("não propaga mensagens privadas ou interpreta erro HTTP como autorização", async () => {
    for (const transporte of [async () => { throw new Error("privado"); }, async () => ({ status: 503, corpo: xml })]) {
      const resultado = await consultarLocal(doc, transporte);
      expect(resultado.auditoria.motivo).toBe("falha_transporte");
      expect(JSON.stringify(resultado)).not.toContain("privado");
    }
  });

  it("aborta no prazo e ignora a resposta tardia mesmo se o transporte não cancelar", async () => {
    vi.useFakeTimers();
    try {
      const tardia = Promise.withResolvers<{ status: number; corpo: string }>();
      let sinal: AbortSignal | undefined;
      const pendente = consultarLocal(doc, ({ signal }) => { sinal = signal; return tardia.promise; });
      await vi.advanceTimersByTimeAsync(5000);
      expect(sinal?.aborted).toBe(true);
      tardia.resolve({ status: 200, corpo: xml });
      expect((await pendente).auditoria.motivo).toBe("tempo_esgotado");
    } finally {
      vi.useRealTimers();
    }
  });
});
