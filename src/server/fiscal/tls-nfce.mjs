import { X509Certificate } from "node:crypto";
import { rootCertificates } from "node:tls";

// @nfewizard/shared 1.3 acrescenta arquivos às raízes do Node. Um arquivo
// vazio ou apenas DER não comprova que o OpenSSL recebeu uma CA em PEM.
const roots = new Set(rootCertificates.map((pem) => pem.trim()));

function additionalCa(value) {
  const pem = Buffer.isBuffer(value) ? value.toString() : value;
  if (typeof pem !== "string" || !pem.includes("-----BEGIN CERTIFICATE-----") || roots.has(pem.trim())) return false;
  try {
    return new X509Certificate(pem).ca;
  } catch {
    return false;
  }
}

/** @param {import("node:https").Agent} agent */
export function validarTlsNfce(agent) {
  const options = agent?.options;
  if (!options || options.rejectUnauthorized === false || process.env.NODE_TLS_REJECT_UNAUTHORIZED === "0"
    || !Array.isArray(options.ca) || options.ca.length <= rootCertificates.length
    || !options.ca.slice(rootCertificates.length).some(additionalCa)) {
    throw new Error("NFC-e bloqueada. Verifique a cadeia de confiança TLS da instalação fiscal.");
  }
  options.rejectUnauthorized = true;
}
