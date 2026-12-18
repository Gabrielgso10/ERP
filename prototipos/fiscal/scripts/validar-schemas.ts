// Gera NFC-e e DPS de exemplo, assina com um certificado de TESTE e valida
// contra os schemas oficiais, SEM enviar nada para a SEFAZ/Sefin.
//
//   openssl req -x509 -newkey rsa:2048 -nodes -keyout /tmp/k.pem -out /tmp/c.pem -days 30 \
//     -subj "/CN=EMPRESA TESTE:11222333000181"
//   openssl pkcs12 -export -inkey /tmp/k.pem -in /tmp/c.pem -out /tmp/teste.pfx -passout pass:1234
//   CERT=/tmp/teste.pfx npm run validar
//
// A NFC-e é gerada em contingência offline (tpEmis=9), modo em que a biblioteca
// assina e não transmite. A DPS é validada com xmllint (o schema oficial da NFS-e
// usa ^ e $ nos patterns, que o padrão XSD trata como caracteres; tiramos numa cópia).
import { execFileSync } from "node:child_process";
import { cpSync, mkdtempSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { NFCEWizard, NFE_SchemaValidate } from "@nfewizard/nfce";
import NFSe from "@nfewizard/nfse";
import { type Emitente, montarDps, montarNfce } from "../src/index.ts";

const cert = process.env.CERT;
if (!cert) { console.error("Defina CERT com o caminho de um .pfx de teste (senha 1234)."); process.exit(2); }
const pasta = mkdtempSync(join(tmpdir(), "fiscal-"));
const emit: Emitente = {
  cnpj: "11222333000181", razaoSocial: "PADARIA TESTE LTDA", inscricaoEstadual: "123456789012", crt: 1,
  codigoMunicipioIbge: "3550308", opcaoSimplesNacional: 3, inscricaoMunicipal: "12345",
  endereco: { logradouro: "RUA A", numero: "10", bairro: "CENTRO", municipio: "SAO PAULO", uf: "SP", cep: "01001000" },
};
const dfe = { pathCertificado: cert, senhaCertificado: "1234", UF: "SP", CPFCNPJ: emit.cnpj };
let falhas = 0;

// ---- NFC-e
const w = new NFCEWizard();
await w.NFE_LoadEnvironment({ config: {
  dfe, nfe: { ambiente: 2, versaoDF: "4.00", idCSC: 1, tokenCSC: "1".repeat(36) },
  lib: { log: { exibirLogNoConsole: false } },
} });
const nfce = montarNfce({
  referencia: "v", emitente: emit, cpfConsumidor: "12345678909", descontoCentavos: 45,
  itens: [
    { codigo: "P", descricao: "PAO FRANCES", ncm: "19059090", quantidade: 0.5, unidade: "KG", valorUnitarioCentavos: 1890 },
    { codigo: "C", descricao: "CAFE", ncm: "21011110", quantidade: 2, unidade: "UN", valorUnitarioCentavos: 500 },
  ],
  pagamentos: [{ forma: "01", valorCentavos: 2000 }],
}, { emitente: emit, ambiente: "homologacao", serie: "1", numero: 1, codigoNumerico: "12345678", dataEmissao: new Date() });
const ide = nfce.NFe[0].infNFe.ide;
Object.assign(ide, { tpEmis: 9, dhCont: ide.dhEmi, xJust: "Validacao de schema sem transmissao" });
const [nota] = await w.NFCE_Autorizacao(nfce);
const v = await NFE_SchemaValidate(nota.xmlAssinado, "NFeAutorizacao", { validator: "validateSchemaJsBased" });
console.log(`NFC-e: ${v.success ? "OK" : "FALHOU"} ${v.message}`);
if (!v.success) falhas++;

// ---- DPS (NFS-e nacional)
const ws = new NFSe({ dfe: { ...dfe, armazenarXMLConsulta: true, pathXMLConsulta: pasta }, nfse: { ambiente: 2, versao: "1.01" },
  lib: { log: { exibirLogNoConsole: false } } });
const dps = montarDps({
  referencia: "s", emitente: emit, tomador: { nome: "Ana", cpf: "12345678909" }, descricao: "Corte de cabelo",
  valorCentavos: 4550, codigoTributacaoNacional: "060101",
}, { emitente: emit, ambiente: "homologacao", serie: "1", numero: 1, dataEmissao: new Date() });
try { await ws.Autorizacao(dps); } catch { /* o envio falha de propósito: sem CNPJ real */ }
const xmlDps = readdirSync(pasta).find((f) => f.endsWith("consulta.xml"));
if (!xmlDps) { console.log("DPS: XML assinado não foi gerado"); falhas++; } else {
  const xsd = join(pasta, "xsd");
  const origem = join(import.meta.dirname, "../node_modules/@nfewizard/shared/resources/schemas/nfse");
  cpSync(origem, xsd, { recursive: true });
  for (const f of readdirSync(xsd).filter((f) => f.endsWith(".xsd"))) {
    const p = join(xsd, f);
    writeFileSync(p, readFileSync(p, "utf8").replace(/pattern value="\^([^"]*)\$"/g, 'pattern value="$1"'));
  }
  try {
    execFileSync("xmllint", ["--noout", "--schema", join(xsd, "DPS_v1.01.xsd"), join(pasta, xmlDps)], { stdio: "pipe" });
    console.log("DPS: OK XML válido.");
  } catch (e: any) {
    const msg = String(e.stderr ?? e.message);
    if (e.code === "ENOENT") console.log("DPS: instale o xmllint (libxml2-utils) para validar.");
    else { console.log("DPS: FALHOU", msg); falhas++; }
  }
}
process.exit(falhas ? 1 : 0);
