import "server-only";
import forge from "node-forge";

export type CertificateInfo = { subject: string; cnpj: string | null; validFrom: Date; validTo: Date };

/**
 * Abre o certificado A1 (.pfx/.p12) com a senha e devolve titular, CNPJ e validade.
 * Lança erro com mensagem amigável se a senha estiver errada ou o arquivo não for um A1.
 */
export function readCertificate(pfx: Buffer, password: string): CertificateInfo {
  let p12: forge.pkcs12.Pkcs12Pfx;
  try {
    const asn1 = forge.asn1.fromDer(forge.util.createBuffer(pfx.toString("binary")));
    p12 = forge.pkcs12.pkcs12FromAsn1(asn1, false, password);
  } catch {
    throw new Error("Não foi possível abrir o certificado. Confira a senha e se o arquivo é o .pfx do certificado A1.");
  }
  const bags = p12.getBags({ bagType: forge.pki.oids.certBag })[forge.pki.oids.certBag] ?? [];
  const keyBags = p12.getBags({ bagType: forge.pki.oids.pkcs8ShroudedKeyBag })[forge.pki.oids.pkcs8ShroudedKeyBag] ?? [];
  if (keyBags.length === 0) throw new Error("O arquivo não tem a chave privada. Exporte o A1 com a chave privada.");
  // O certificado do titular é o que não é de autoridade certificadora.
  const certs = bags.map((b) => b.cert).filter((c): c is forge.pki.Certificate => !!c);
  const cert =
    certs.find((c) => {
      const bc = c.getExtension("basicConstraints") as { cA?: boolean } | null;
      return !bc?.cA;
    }) ?? certs[0];
  if (!cert) throw new Error("Nenhum certificado encontrado no arquivo.");
  const cn = String(cert.subject.getField("CN")?.value ?? "");
  // ICP-Brasil: "RAZAO SOCIAL:12345678000199"
  const cnpj = cn.match(/:(\d{14})\b/)?.[1] ?? null;
  return { subject: cn, cnpj, validFrom: cert.validity.notBefore, validTo: cert.validity.notAfter };
}
