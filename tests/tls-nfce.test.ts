import { Agent } from "node:https";
import { rootCertificates } from "node:tls";
import forge from "node-forge";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { validarTlsNfce } from "@/server/fiscal/tls-nfce.mjs";

// Mesma disposição do @nfewizard/shared 1.3. Nenhum agente abre uma conexão.
const roots = rootCertificates.map((pem) => Buffer.from(pem));
const bloqueio = /NFC-e bloqueada/;
let ca: Buffer;
let folha: Buffer;

beforeAll(() => {
  const { pki } = forge;
  const keys = pki.rsa.generateKeyPair(2048);
  function emitir(isCa: boolean) {
    const cert = pki.createCertificate();
    cert.publicKey = keys.publicKey;
    cert.serialNumber = isCa ? "01" : "02";
    const name = [{ name: "commonName", value: "teste.invalid" }];
    cert.setSubject(name);
    cert.setIssuer(name);
    cert.validity.notAfter = new Date(Date.now() + 3600000);
    cert.setExtensions([{ name: "basicConstraints", cA: isCa, critical: true }]);
    cert.sign(keys.privateKey, forge.md.sha256.create());
    return Buffer.from(pki.certificateToPem(cert));
  }
  ca = emitir(true);
  folha = emitir(false);
}, 15000);

afterEach(() => vi.unstubAllEnvs());

describe("guarda TLS da NFC-e", () => {
  it("recusa agente vazio e agente só com as raízes do Node", () => {
    expect(() => validarTlsNfce(new Agent())).toThrow(bloqueio);
    expect(() => validarTlsNfce(new Agent({ ca: roots }))).toThrow(bloqueio);
  });

  it("recusa arquivo vazio, PEM inválido, raiz repetida e certificado sem autoridade", () => {
    for (const extra of [Buffer.alloc(0), Buffer.from("-----BEGIN CERTIFICATE-----\ninválido"), roots[0], folha]) {
      expect(() => validarTlsNfce(new Agent({ ca: [...roots, extra] }))).toThrow(bloqueio);
    }
  });

  it("recusa agente sem verificação mesmo com CA adicional", () => {
    const agent = new Agent({ ca: [...roots, ca], rejectUnauthorized: false });
    expect(() => validarTlsNfce(agent)).toThrow(bloqueio);
  });

  it("recusa verificação desativada no ambiente mesmo com agente estrito", () => {
    vi.stubEnv("NODE_TLS_REJECT_UNAUTHORIZED", "0");
    const agent = new Agent({ ca: [...roots, ca], rejectUnauthorized: true });
    expect(() => validarTlsNfce(agent)).toThrow(bloqueio);
  });

  it("exige verificação explícita com uma CA adicional válida", () => {
    const agent = new Agent({ ca: [...roots, ca] });
    validarTlsNfce(agent);
    expect(agent.options.rejectUnauthorized).toBe(true);
  });
});
