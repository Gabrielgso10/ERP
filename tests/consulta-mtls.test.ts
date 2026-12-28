import { readFileSync } from "node:fs";
import { createServer } from "node:https";
import type { RequestListener } from "node:http";
import { once } from "node:events";
import forge from "node-forge";
import { beforeAll, describe, expect, it, vi } from "vitest";
import { consultarLocal } from "@/server/fiscal/consulta-local";
import { transporteLocal, type Identidade } from "./support/consulta-mtls";

vi.mock("server-only", () => ({}));

const resposta = readFileSync(new URL("./fixtures/consulta-sp.xml", import.meta.url), "utf8");
const pedido = readFileSync(new URL("./fixtures/pedido-consulta-sp.xml", import.meta.url), "utf8").trim();
const doc = {
  tpAmb: "2" as const, cnpj: "11222333000181", chNFe: "35261211222333000181650010000000011123456780",
  protocoloAutorizacao: null, cancelamentoPendente: false,
};

// Certificados efêmeros. Nenhum PEM é gravado em disco.
function emitir(nome: string, uso: "ca" | "serverAuth" | "clientAuth", emissor?: Identidade, vencido = false) {
  const { pki } = forge;
  const par = pki.rsa.generateKeyPair(2048);
  const cert = pki.createCertificate();
  cert.publicKey = par.publicKey;
  cert.serialNumber = "01" + forge.util.bytesToHex(forge.random.getBytesSync(12));
  cert.validity.notBefore = new Date(Date.now() - 3600000);
  cert.validity.notAfter = new Date(Date.now() + (vencido ? -60000 : 3600000));
  cert.setSubject([{ name: "commonName", value: nome }]);
  cert.setIssuer(emissor ? pki.certificateFromPem(emissor.cert).subject.attributes : cert.subject.attributes);
  cert.setExtensions([
    { name: "basicConstraints", cA: uso === "ca", critical: true },
    { name: "keyUsage", digitalSignature: true, keyCertSign: uso === "ca" },
    ...(uso === "ca" ? [] : [{ name: "extKeyUsage", [uso]: true }]),
    ...(uso === "serverAuth" ? [{ name: "subjectAltName", altNames: [{ type: 2, value: nome }] }] : []),
  ]);
  cert.sign(emissor ? pki.privateKeyFromPem(emissor.key) : par.privateKey, forge.md.sha256.create());
  return { cert: pki.certificateToPem(cert), key: pki.privateKeyToPem(par.privateKey) };
}

let ca: Identidade, outra: Identidade, servidor: Identidade, cliente: Identidade;
beforeAll(() => {
  ca = emitir("CA local", "ca");
  outra = emitir("Outra CA local", "ca");
  servidor = emitir("localhost", "serverAuth", ca);
  cliente = emitir("Cliente teste", "clientAuth", ca);
}, 30000);

async function ensaio(handler: RequestListener, opcoes: { servidor?: Identidade; cliente?: Identidade; raiz?: string } = {}) {
  const server = createServer({
    ...(opcoes.servidor ?? servidor), ca: ca.cert, requestCert: true, rejectUnauthorized: true, minVersion: "TLSv1.2",
  }, handler);
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  try {
    return await consultarLocal(doc, transporteLocal(server, opcoes.raiz ?? ca.cert, opcoes.cliente ?? cliente));
  } finally {
    server.closeAllConnections();
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
}

describe("consulta SOAP com mTLS exclusivamente local", () => {
  it("autentica os dois lados e leva a resposta ao avaliador", async () => {
    let recebido = "";
    const resultado = await ensaio((req, res) => {
      req.on("data", (parte) => { recebido += parte; });
      req.on("end", () => {
        res.writeHead(200, { "Content-Type": "application/soap+xml; charset=utf-8" });
        res.end(resposta);
      });
    });
    expect(recebido).toBe(pedido);
    expect(resultado.evidencia.tipo).toBe("autorizacao");
    expect(resultado.auditoria.oficial).toBe(false);
  });

  it.each(["CA", "nome", "cliente", "sem certificado", "cliente vencido", "servidor vencido"])("recusa identidade inválida: %s", async (caso) => {
    const handler = vi.fn<RequestListener>((_, res) => res.end());
    const opcoes = caso === "CA" ? { raiz: outra.cert }
      : caso === "nome" ? { servidor: emitir("outro.invalid", "serverAuth", ca) }
      : caso === "cliente" ? { cliente: emitir("Incorreto", "clientAuth", outra) }
      : caso === "sem certificado" ? { cliente: { key: "", cert: "" } }
      : caso === "cliente vencido" ? { cliente: emitir("Cliente", "clientAuth", ca, true) }
      : { servidor: emitir("localhost", "serverAuth", ca, true) };
    const r = await ensaio(handler, opcoes);
    expect(handler).not.toHaveBeenCalled();
    expect(r.auditoria.motivo).toBe("falha_transporte");
    expect(JSON.stringify(r)).not.toMatch(/PRIVATE KEY|CERTIFICATE|11222333000181/);
  }, 15000);

  it("não segue redirecionamento", async () => {
    const rotas: string[] = [];
    const r = await ensaio((req, res) => {
      rotas.push(req.url!);
      res.writeHead(307, { Location: "/outra-rota" });
      res.end();
    });
    expect(rotas).toEqual(["/consulta"]);
    expect(r.auditoria.motivo).toBe("falha_transporte");
  });

  it.each(["declarado", "fragmentado"])("limita o corpo %s antes do parser", async (modo) => {
    const r = await ensaio((_, res) => {
      res.setHeader("Content-Type", "application/soap+xml");
      if (modo === "declarado") res.setHeader("Content-Length", 65537);
      res.write(Buffer.alloc(65536));
      res.end("x");
    });
    expect(r.auditoria.motivo).toBe("falha_transporte");
  });

  it("recusa conteúdo não SOAP mesmo com corpo de autorização", async () => {
    const r = await ensaio((_, res) => {
      res.writeHead(200, { "Content-Type": "text/html" });
      res.end(resposta);
    });
    expect(r.auditoria.motivo).toBe("falha_transporte");
  });

  it("aborta a conexão quando o servidor não responde", async () => {
    let chegou = false;
    const r = await ensaio(() => { chegou = true; });
    expect(chegou).toBe(true);
    expect(r.auditoria.motivo).toBe("tempo_esgotado");
  }, 15000);
});
