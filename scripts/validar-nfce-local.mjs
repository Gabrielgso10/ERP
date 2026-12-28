// Somente geração local. Não chamar Exec, autorização ou transmissão neste ensaio.
import assert from "node:assert/strict";
import { randomBytes, createHash } from "node:crypto";
import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { NFCEWizard, NFCEAutorizacaoService } from "@nfewizard/nfce";
import { XmlParser } from "@nfewizard/shared";
import { selfSignedPfx } from "../tests/support/certificado.ts";
import { montarNfce, chaveDeAcesso, paraContingenciaOffline } from "../src/lib/fiscal/emissor.ts";

const pacote = process.argv[2];
assert.equal(createHash("sha256").update(readFileSync(pacote)).digest("hex"),
  "47816c411efac8b585e98d2f7526e9ccf30c96aa4824599f3684270adaf5f25b", "Esperado PL_010i_v1.02 da SVRS");
const exemplos = [];
for (const cnpj of ["11222333000181", "12ABC34501DE35"]) {
  const emitente = {
    cnpj, razaoSocial: "PADARIA TESTE LTDA", inscricaoEstadual: "123456789012",
    crt: 1, codigoMunicipioIbge: "3550308",
    endereco: { logradouro: "RUA A", numero: "10", bairro: "CENTRO", municipio: "SAO PAULO", uf: "SP", cep: "01001000" },
  };
  const senha = randomBytes(18).toString("hex");
  const w = new NFCEWizard();
  await w.NFE_LoadEnvironment({ config: {
    dfe: { pathCertificado: selfSignedPfx(cnpj, senha), senhaCertificado: senha, UF: "SP", CPFCNPJ: cnpj },
    nfe: { ambiente: 2, versaoDF: "4.00", idCSC: 1, tokenCSC: "1".repeat(36) },
    lib: { connection: { timeout: 30000 }, useForSchemaValidation: "validateSchemaJsBased" },
  } });
  for (const codigo of ["102", "103", "300", "400", "500"]) {
    const grupo = codigo === "500" ? "ICMSSN500" : "ICMSSN102";
    const dataEmissao = new Date("2026-12-10T15:00:00Z");
    const normal = montarNfce({
      referencia: "sintetica", emitente, ...(codigo === "102" ? { cpfConsumidor: "52998224725" } : { cnpjConsumidor: "12ABC34501DE35" }),
      itens: [{ codigo: "P", descricao: "PAO", unidade: "UN", quantidade: 1, valorUnitarioCentavos: 1000, ncm: "19059090", icmsSituacaoTributaria: codigo }],
      pagamentos: [{ forma: "01", valorCentavos: 1000 }],
    }, { emitente, ambiente: "homologacao", serie: "1", numero: 1, codigoNumerico: "12345678", dataEmissao });
    for (const payload of [normal, paraContingenciaOffline(normal, dataEmissao)]) {
      const key = chaveDeAcesso(payload);
      const service = new NFCEAutorizacaoService(w.environment, w.utility, w.xmlBuilder, {}, w.saveFiles, w.gerarConsulta);
      service.gerarXml(structuredClone(payload));
      const xml = service.xmlNFe[0];
      assert.ok(xml.includes('Id="NFe' + key + '"'), "Chave divergente");
      assert.ok(xml.includes("<CNPJ>" + cnpj + "</CNPJ>"));
      assert.ok(xml.includes("?p=" + key + "|"), "QR divergente");
      assert.ok(xml.includes("<" + grupo + ">"));
      const parsed = new XmlParser().convertXmlEnvioNFeToJson(xml);
      assert.equal(chaveDeAcesso(parsed), key, "Chave após releitura do XML");
      const info = [parsed.NFe].flat()[0].infNFe;
      assert.equal(String([info.det].flat()[0].imposto.ICMS[grupo].CSOSN), codigo);
      if (codigo === "500") assert.match(xml, /<dest><CNPJ>12ABC34501DE35<\/CNPJ>/);
      exemplos.push(xml);
    }
  }
}
const valida = spawnSync("python3", ["-c", `
import json, sys, tempfile, zipfile
from pathlib import Path
from lxml import etree
with tempfile.TemporaryDirectory() as tmp, zipfile.ZipFile(sys.argv[1]) as z:
    for name in z.namelist():
        if "/NFe/" in name and name.endswith(".xsd"):
            (Path(tmp) / Path(name).name).write_bytes(z.read(name))
    schema = etree.XMLSchema(etree.parse(str(Path(tmp) / "nfe_v4.00.xsd")))
    for xml in json.load(sys.stdin):
        schema.assertValid(etree.fromstring(xml.encode()))
        errado = xml.replace("ICMSSN500", "ICMSSN102") if "ICMSSN500" in xml else xml.replace("ICMSSN102", "ICMSSN500")
        if schema.validate(etree.fromstring(errado.encode())):
            raise ValueError("Grupo trocado passou pelo XSD")
`, pacote], { input: JSON.stringify(exemplos), encoding: "utf8" });
assert.equal(valida.status, 0, valida.stderr);
console.log(exemplos.length, "XML válidos e respectivos controles negativos recusados (PL_010i v1.02).");
