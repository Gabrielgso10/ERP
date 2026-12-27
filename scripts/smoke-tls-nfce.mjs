// Executado sem rede externa, como o usuário final da imagem. Só identidades efêmeras.
import assert from "node:assert/strict";
import { once } from "node:events";
import { createServer, get } from "node:https";
import { randomBytes } from "node:crypto";
import { rootCertificates } from "node:tls";
import { NFCEWizard } from "@nfewizard/nfce";
import { LoadCertificate } from "@nfewizard/shared";
import forge from "node-forge";
import { validarTlsNfce } from "../src/server/fiscal/tls-nfce.mjs";

const { pki } = forge;
function emitir(nome, emissor) {
  const { publicKey, privateKey } = pki.rsa.generateKeyPair(2048);
  const cert = pki.createCertificate();
  cert.publicKey = publicKey;
  cert.serialNumber = "01" + randomBytes(12).toString("hex");
  cert.validity.notBefore = new Date(Date.now() - 60000);
  cert.validity.notAfter = new Date(Date.now() + 3600000);
  cert.setSubject([{ name: "commonName", value: nome }]);
  cert.setIssuer(emissor ? emissor.cert.subject.attributes : cert.subject.attributes);
  cert.setExtensions([
    { name: "basicConstraints", cA: !emissor, critical: true },
    ...(emissor ? [{ name: "subjectAltName", altNames: [{ type: 2, value: nome }] }] : []),
  ]);
  cert.sign(emissor?.privateKey ?? privateKey, forge.md.sha256.create());
  return { cert, privateKey, pem: pki.certificateToPem(cert) };
}

const ca = emitir("Raiz local");
const cliente = emitir("cliente.invalid", ca);
const servidor = emitir("teste.invalid", ca);
const senha = randomBytes(16).toString("hex");
const pfx = forge.pkcs12.toPkcs12Asn1(cliente.privateKey, cliente.cert, senha, { algorithm: "3des" });
const config = {
  dfe: { pathCertificado: Buffer.from(forge.asn1.toDer(pfx).getBytes(), "binary"), senhaCertificado: senha },
  nfe: { ambiente: 2, versaoDF: "4.00" },
  lib: { connection: { timeout: 30000 } },
};
const wizard = new NFCEWizard();
await wizard.NFE_LoadEnvironment({ config });
const agent = wizard.getEnvironment().getHttpAgent();
validarTlsNfce(agent);
const extras = agent.options.ca.length - rootCertificates.length;

// Simular ausência sem apagar arquivos da imagem nem modificar protótipos globais.
class SemBundle extends LoadCertificate {
  resolveCaCertsDir() { return null; }
}
const ausente = await new SemBundle(config).loadCertificate();
assert.throws(() => validarTlsNfce(ausente.agent), /NFC-e bloqueada/);
ausente.agent.destroy();
assert.throws(() => validarTlsNfce({ options: { ...agent.options, rejectUnauthorized: false } }), /bloqueada/);
assert.throws(() => validarTlsNfce({ options: { ca: [...rootCertificates, "inválida"] } }), /bloqueada/);

const server = createServer({
  cert: servidor.pem, key: pki.privateKeyToPem(servidor.privateKey),
  requestCert: true, rejectUnauthorized: true, ca: ca.pem,
}, (_, res) => res.end("ok"));
server.listen(0, "127.0.0.1");
await once(server, "listening");
function consultar(servername) {
  return new Promise((resolve, reject) => {
    get({
      agent, host: "127.0.0.1", port: server.address().port, servername,
      signal: AbortSignal.timeout(5000),
    }, (res) => {
      res.on("error", reject).on("end", () => resolve(res.statusCode)).resume();
    }).on("error", reject);
  });
}
try {
  await assert.rejects(consultar("teste.invalid"), (error) =>
    ["SELF_SIGNED_CERT_IN_CHAIN", "UNABLE_TO_VERIFY_LEAF_SIGNATURE", "UNABLE_TO_GET_ISSUER_CERT_LOCALLY"].includes(error.code));
  // A raiz de laboratório só é adicionada depois de provar a rejeição.
  agent.options.ca.push(Buffer.from(ca.pem));
  await assert.rejects(consultar("outro.invalid"), { code: "ERR_TLS_CERT_ALTNAME_INVALID" });
  assert.equal(await consultar("teste.invalid"), 200);
  console.log("NFC-e TLS OK, entradas adicionais no agente:", extras);
} finally {
  agent.destroy();
  server.close();
}
