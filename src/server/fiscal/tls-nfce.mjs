import { X509Certificate } from "node:crypto";
import { rootCertificates } from "node:tls";

// @nfewizard/shared 1.3 acrescenta arquivos às raízes do Node. Um arquivo
// vazio ou apenas DER não comprova que o OpenSSL recebeu uma CA em PEM.
const roots = new Set(rootCertificates.map((pem) => pem.replace(/\s/g, "")));

function additionalCa(value) {
  const pem = Buffer.isBuffer(value) ? value.toString() : value;
  if (typeof pem !== "string") return false;
  // Um arquivo pode conter várias gerações de CAs. Basta uma adicional vigente.
  // A cadeia do servidor e o nome do host continuam a cargo do TLS na conexão.
  const now = Date.now();
  for (const [block] of pem.matchAll(/-----BEGIN CERTIFICATE-----[\s\S]*?-----END CERTIFICATE-----/g)) {
    if (roots.has(block.replace(/\s/g, ""))) continue;
    try {
      const cert = new X509Certificate(block);
      if (cert.ca && Date.parse(cert.validFrom) <= now && now <= Date.parse(cert.validTo)) return true;
    } catch {
      // Um bloco ilegível não comprova confiança. Examine os demais.
    }
  }
  return false;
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
