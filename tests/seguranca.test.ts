import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import forge from "node-forge";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { FiscalSettings } from "@/db/schema";
import { contentSecurityPolicy } from "@/lib/csp";
import { passwordProblem } from "@/lib/permissions";
import { clientAddress } from "@/lib/rate-limit";
import { secretProblem } from "@/lib/secrets";
import { selfSignedPfx } from "./support/certificado";

vi.mock("server-only", () => ({}));

const SECRET = "chave-de-teste-0123456789abcdef";
const PFX_PASSWORD = "senha-do-pfx-77";
const CNPJ = "11222333000181";
const dirs: string[] = [];
function tempDir() {
  const dir = mkdtempSync(path.join(tmpdir(), "erp-seg-"));
  dirs.push(dir);
  return dir;
}

afterEach(() => {
  vi.unstubAllEnvs();
  for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true });
});

describe("chaves do servidor", () => {
  it("recusa em produção as chaves de exemplo do repositório", () => {
    for (const file of [".env.example", ".env.producao.example"]) {
      const value = readFileSync(file, "utf8").match(/^AUTH_SECRET=(.+)$/m)![1];
      expect(secretProblem("AUTH_SECRET", value, true)).toMatch(/exemplo/);
      expect(secretProblem("AUTH_SECRET", value, false)).toBeNull();
    }
    const fiscal = readFileSync(".env.producao.example", "utf8").match(/^FISCAL_SECRET=(.+)$/m)![1];
    expect(secretProblem("FISCAL_SECRET", fiscal, true)).toMatch(/exemplo/);
  });
  it("recusa chave ausente ou curta e aceita uma gerada", () => {
    expect(secretProblem("AUTH_SECRET", undefined, false)).toMatch(/não definido/);
    expect(secretProblem("AUTH_SECRET", "curta", false)).toMatch(/16/);
    expect(secretProblem("AUTH_SECRET", "q8Xv0b3kQm1Zt7Yw5Rr2Pp9Ll4Nn6Hh8Jj0Kk==", true)).toBeNull();
  });
});

describe("endereço do cliente", () => {
  it("usa o que o proxy acrescentou, não o que o cliente inventou", () => {
    expect(clientAddress("1.2.3.4, 203.0.113.9")).toBe("203.0.113.9");
    expect(clientAddress("::ffff:203.0.113.9")).toBe("203.0.113.9");
    expect(clientAddress(null)).toBe("local");
  });
  it("junta os endereços IPv6 da mesma rede", () => {
    const net = clientAddress("2804:14c:65:8a::1");
    expect(net).toBe("2804:14c:65:8a::/64");
    expect(clientAddress("2804:014c:0065:008a:ffff:1:2:3")).toBe(net);
    expect(clientAddress("2804:14c:65:8b::1")).not.toBe(net);
    expect(clientAddress("::1")).toBe("0:0:0:0::/64");
  });
});

describe("senhas fáceis", () => {
  it("recusa as mais tentadas e aceita as outras", () => {
    for (const p of ["senha123", "Senha@2026", "senha12345", "padaria2026", "12345678a", "Flamengo10", "admin123123"]) {
      expect(passwordProblem(p), p).toMatch(/fácil/);
    }
    for (const p of ["balcao-7421", "forno7quente", "provisoria1", "senha8130572"]) expect(passwordProblem(p), p).toBeNull();
  });
});

it("a política de conteúdo não libera script embutido", () => {
  const script = contentSecurityPolicy("abc").split("; ").find((d) => d.startsWith("script-src"))!;
  expect(script).toContain("'nonce-abc'");
  expect(script).not.toContain("unsafe-inline");
});

describe("certificado A1", () => {
  it("abre um certificado normal e recusa um que travaria o servidor", async () => {
    const { readCertificate } = await import("@/server/fiscal/certificate");
    expect(readCertificate(selfSignedPfx(CNPJ, PFX_PASSWORD), PFX_PASSWORD).cnpj).toBe(CNPJ);
    // De novo: o limite vale por arquivo, não acumula entre envios.
    expect(readCertificate(selfSignedPfx(CNPJ, PFX_PASSWORD), PFX_PASSWORD).cnpj).toBe(CNPJ);

    const asn1 = forge.asn1.fromDer(selfSignedPfx(CNPJ, PFX_PASSWORD).toString("binary"));
    const mac = (asn1.value as forge.asn1.Asn1[])[2].value as forge.asn1.Asn1[];
    mac[2] = forge.asn1.create(forge.asn1.Class.UNIVERSAL, forge.asn1.Type.INTEGER, false, forge.asn1.integerToDer(2_000_000_000).getBytes());
    const heavy = Buffer.from(forge.asn1.toDer(asn1).getBytes(), "binary");
    const start = Date.now();
    expect(() => readCertificate(heavy, PFX_PASSWORD)).toThrow(/Não foi possível abrir/);
    expect(Date.now() - start).toBeLessThan(2000);
  });

  it("o limite só vale durante a leitura do certificado, não para o resto do processo", async () => {
    const { readCertificate } = await import("@/server/fiscal/certificate");
    const derive = (n: number) => forge.pkcs5.pbkdf2("senha", "sal", n, 16);
    derive(200_000);
    readCertificate(selfSignedPfx(CNPJ, PFX_PASSWORD), PFX_PASSWORD);
    // Leitura que falha também precisa devolver o processo ao normal.
    expect(() => readCertificate(selfSignedPfx(CNPJ, PFX_PASSWORD), "errada")).toThrow();
    for (let i = 0; i < 2; i++) expect(derive(200_000)).toHaveLength(16);
    expect(readCertificate(selfSignedPfx(CNPJ, PFX_PASSWORD), PFX_PASSWORD).cnpj).toBe(CNPJ);
  });

  it("carregar o emissor não grava certificado, senha nem CSC em disco", async () => {
    const data = tempDir();
    vi.stubEnv("FISCAL_DATA_DIR", data);
    vi.stubEnv("FISCAL_SECRET", SECRET);
    const { encrypt } = await import("@/server/fiscal/crypto");
    const { nfceClient, nfseClient } = await import("@/server/fiscal/clients");
    const pfx = selfSignedPfx(CNPJ, PFX_PASSWORD);
    const printed = [vi.spyOn(console, "error"), vi.spyOn(console, "log"), vi.spyOn(process.stderr, "write"), vi.spyOn(process.stdout, "write")];
    const settings = {
      companyId: "empresa-1",
      environment: "homologacao",
      state: "SP",
      cnpj: CNPJ,
      certEnc: encrypt(pfx),
      certPasswordEnc: encrypt(PFX_PASSWORD),
      cscId: 1,
      cscEnc: encrypt("CSC-DE-TESTE"),
    } as FiscalSettings;
    await nfceClient(settings);
    await nfseClient(settings);
    await new Promise((r) => setTimeout(r, 300));
    const output = JSON.stringify(printed.flatMap((s) => s.mock.calls as unknown[][]));
    vi.restoreAllMocks();

    const written = readdirSync(data, { recursive: true, withFileTypes: true })
      .filter((f) => f.isFile())
      .map((f) => readFileSync(path.join(f.parentPath, f.name), "utf8"))
      .join("\n");
    for (const secret of [PFX_PASSWORD, "CSC-DE-TESTE", pfx.toString("base64").slice(0, 40), [...pfx.subarray(0, 12)].join(",")]) {
      expect(written).not.toContain(secret);
      expect(output).not.toContain(secret);
    }
    if (process.platform !== "win32") expect(statSync(path.join(data, "empresa-1")).mode & 0o077).toBe(0);
  });

  it("apaga os logs antigos da biblioteca e preserva o resto", async () => {
    const data = tempDir();
    vi.stubEnv("FISCAL_DATA_DIR", data);
    const logs = path.join(data, "empresa-1", "logs");
    const xmls = path.join(data, "empresa-1", "autorizados");
    mkdirSync(logs, { recursive: true });
    mkdirSync(xmls, { recursive: true });
    for (const f of ["app.jsonl", "app.1.jsonl", "error.jsonl", "http.jsonl", "anotacao.txt"]) writeFileSync(path.join(logs, f), "x");
    writeFileSync(path.join(xmls, "nota.xml"), "<x/>");
    const { removeLegacyFiscalLogs } = await import("@/server/fiscal/workdir");
    removeLegacyFiscalLogs();
    expect(readdirSync(logs)).toEqual(["anotacao.txt"]);
    expect(existsSync(path.join(xmls, "nota.xml"))).toBe(true);
    vi.stubEnv("FISCAL_DATA_DIR", path.join(data, "nao-existe"));
    expect(() => removeLegacyFiscalLogs()).not.toThrow();
  });
});
