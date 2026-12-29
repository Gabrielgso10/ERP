import "server-only";
import { normalizeCnpj } from "@/lib/format";
import { spawnSync } from "node:child_process";
import path from "node:path";
import type { FiscalSettings } from "@/db/schema";
import { AMBIENTE, type ClienteNfce, type ClienteNfse } from "@/lib/fiscal/emissor";
import { cancelarComTroca } from "@/lib/fiscal/evento-cancelamento";
import { decrypt, decryptText } from "./crypto";
import { workDir } from "./workdir";
import { validarTlsNfce } from "./tls-nfce.mjs";

/**
 * Clientes reais da SEFAZ (NFC-e) e da Sefin Nacional (NFS-e), via NFeWizard (GPL-3.0, roda só
 * no servidor). Carregados sob demanda: quem só usa simulação nunca abre essas bibliotecas.
 */
let openssl: boolean | undefined;

/** A biblioteca fiscal lê o certificado A1 com o programa `openssl`. A imagem Docker já o inclui. */
export function opensslAvailable(): boolean {
  if (openssl === undefined) {
    const r = spawnSync("openssl", ["version"], { timeout: 5000, windowsHide: true });
    openssl = !r.error && r.status === 0;
  }
  return openssl;
}

export const OPENSSL_MISSING =
  "o servidor não tem o programa openssl, que a emissão usa para ler o certificado A1. No Windows, instale o Git for Windows ou o OpenSSL e inclua a pasta do openssl.exe no PATH; a imagem Docker já o inclui.";

function baseConfig(s: FiscalSettings) {
  if (/[A-Z]/.test(normalizeCnpj(s.cnpj))) throw new Error("CNPJ alfanumérico disponível somente em simulação.");
  if (!s.certEnc || !s.certPasswordEnc) throw new Error("Envie o certificado A1 em Configurações > Nota fiscal.");
  if (s.environment === "simulacao") throw new Error("Ambiente de simulação não envia notas.");
  if (!opensslAvailable()) throw new Error(`Não foi possível ler o certificado: ${OPENSSL_MISSING}`);
  const pasta = workDir(s.companyId);
  const dfe = {
    pathCertificado: decrypt(s.certEnc),
    senhaCertificado: decryptText(s.certPasswordEnc)!,
    UF: (s.state ?? "").toUpperCase(),
    CPFCNPJ: normalizeCnpj(s.cnpj),
    armazenarXMLAutorizacao: true,
    pathXMLAutorizacao: path.join(pasta, "autorizados"),
    armazenarXMLRetorno: true,
    pathXMLRetorno: path.join(pasta, "retornos"),
    armazenarXMLConsulta: false,
  };
  const lib = {
    connection: { timeout: 30000 },
    // Sem `log`, de propósito: com ele a biblioteca registra a configuração inteira, inclusive o
    // certificado e a senha. Os erros já ficam na mensagem da nota.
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
  validarTlsNfce(w.getEnvironment().getHttpAgent());
  const emissor = w as unknown as ClienteNfce;
  return {
    NFCE_Autorizacao: (dados) => emissor.NFCE_Autorizacao(dados),
    NFCE_TransmitirContingencia: (dados) => emissor.NFCE_TransmitirContingencia(dados),
    NFCE_Cancelamento: (evento) => cancelarComTroca(emissor, evento),
  };
}

export async function nfseClient(s: FiscalSettings): Promise<ClienteNfse> {
  const { dfe, lib, ambiente } = baseConfig(s);
  const { default: NFSe } = await import("@nfewizard/nfse");
  return new NFSe({ dfe, nfse: { ambiente, versao: "1.01" }, lib } as never) as unknown as ClienteNfse;
}

/**
 * Converte o XML assinado da NFC-e de contingência para o JSON da biblioteca, para retransmitir.
 * O conversor da biblioteca devolve tpEmis e mod como texto (a checagem dela compara com número)
 * e mantém Id, assinatura e QR Code, que ela mesma gera de novo; o helper ajusta as duas coisas.
 */
export async function contingencyPayloadFromXml(xml: string): Promise<Record<string, unknown>> {
  const { XmlParser } = await import("@nfewizard/shared");
  const json = new XmlParser().convertXmlEnvioNFeToJson(xml) as { NFe: unknown };
  const notas = (Array.isArray(json.NFe) ? json.NFe : [json.NFe]) as Record<string, unknown>[];
  for (const nota of notas) {
    const inf = nota.infNFe as Record<string, unknown> | undefined;
    const ide = inf?.ide as Record<string, unknown> | undefined;
    if (!inf || !ide) throw new Error("XML da NFC-e sem grupo ide.");
    ide.tpEmis = Number(ide.tpEmis);
    ide.mod = Number(ide.mod);
    // A biblioteca recalcula chave (Id, cDV), assinatura e QR Code; o mesmo conteúdo gera a mesma chave.
    delete inf.Id;
    delete inf.versao;
    delete ide.cDV;
    delete nota.Signature;
    delete nota.infNFeSupl;
    delete nota.xmlns;
  }
  return json as Record<string, unknown>;
}
