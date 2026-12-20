import "server-only";
import { mkdirSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import type { FiscalSettings } from "@/db/schema";
import { AMBIENTE, type ClienteNfce, type ClienteNfse } from "@/lib/fiscal/emissor";
import { decrypt, decryptText } from "./crypto";

/**
 * Clientes reais da SEFAZ (NFC-e) e da Sefin Nacional (NFS-e), via NFeWizard (GPL-3.0, roda só
 * no servidor). Carregados sob demanda: quem só usa simulação nunca abre essas bibliotecas.
 */
function workDir(companyId: string) {
  const dir = path.join(process.env.FISCAL_DATA_DIR || path.join(tmpdir(), "erp-fiscal"), companyId);
  mkdirSync(dir, { recursive: true });
  return dir;
}

function baseConfig(s: FiscalSettings) {
  if (!s.certEnc || !s.certPasswordEnc) throw new Error("Envie o certificado A1 em Configurações > Nota fiscal.");
  if (s.environment === "simulacao") throw new Error("Ambiente de simulação não envia notas.");
  const pasta = workDir(s.companyId);
  const dfe = {
    pathCertificado: decrypt(s.certEnc),
    senhaCertificado: decryptText(s.certPasswordEnc)!,
    UF: (s.state ?? "").toUpperCase(),
    CPFCNPJ: (s.cnpj ?? "").replace(/\D/g, ""),
    armazenarXMLAutorizacao: true,
    pathXMLAutorizacao: path.join(pasta, "autorizados"),
    armazenarXMLRetorno: true,
    pathXMLRetorno: path.join(pasta, "retornos"),
    armazenarXMLConsulta: false,
  };
  const lib = {
    connection: { timeout: 30000 },
    log: { exibirLogNoConsole: false, armazenarLogs: true, pathLogs: path.join(pasta, "logs") },
    useForSchemaValidation: "validateSchemaJsBased" as const, // não precisa de Java
  };
  return { dfe, lib, ambiente: AMBIENTE[s.environment] };
}

export async function nfceClient(s: FiscalSettings): Promise<ClienteNfce> {
  const { dfe, lib, ambiente } = baseConfig(s);
  if (!s.cscId || !s.cscEnc) throw new Error("Informe o CSC e o ID do CSC em Configurações > Nota fiscal.");
  const { NFCEWizard } = await import("@nfewizard/nfce");
  const w = new NFCEWizard();
  await w.NFE_LoadEnvironment({
    // A lib lê a configuração da NFC-e na chave `nfe` (o README dela diz `nfce`).
    config: { dfe, nfe: { ambiente, versaoDF: "4.00", idCSC: s.cscId, tokenCSC: decryptText(s.cscEnc)! }, lib },
  } as never);
  return w as unknown as ClienteNfce;
}

export async function nfseClient(s: FiscalSettings): Promise<ClienteNfse> {
  const { dfe, lib, ambiente } = baseConfig(s);
  const { default: NFSe } = await import("@nfewizard/nfse");
  return new NFSe({ dfe, nfse: { ambiente, versao: "1.01" }, lib } as never) as unknown as ClienteNfse;
}
