import "server-only";
import { secretProblem } from "@/lib/secrets";
import { createCipheriv, createDecipheriv, createHash, randomBytes } from "node:crypto";

/**
 * Cifra segredos da empresa (certificado A1, senha, CSC) antes de gravar no banco.
 * AES-256-GCM com chave derivada de FISCAL_SECRET (ou AUTH_SECRET, se não houver).
 * Atenção: trocar a chave torna os certificados gravados ilegíveis (é só enviar de novo).
 */
function key(): Buffer {
  const secret = process.env.FISCAL_SECRET || process.env.AUTH_SECRET;
  const problem = secretProblem(process.env.FISCAL_SECRET ? "FISCAL_SECRET" : "AUTH_SECRET", secret);
  if (problem) throw new Error(problem);
  return createHash("sha256").update(`fiscal:${secret}`).digest();
}

export function encrypt(plain: Buffer | string): string {
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", key(), iv);
  const data = Buffer.concat([cipher.update(typeof plain === "string" ? Buffer.from(plain, "utf8") : plain), cipher.final()]);
  return ["v1", iv.toString("base64"), cipher.getAuthTag().toString("base64"), data.toString("base64")].join(".");
}

export function decrypt(token: string): Buffer {
  const [v, iv, tag, data] = token.split(".");
  if (v !== "v1" || !iv || !tag || !data) throw new Error("Segredo em formato desconhecido");
  const decipher = createDecipheriv("aes-256-gcm", key(), Buffer.from(iv, "base64"));
  decipher.setAuthTag(Buffer.from(tag, "base64"));
  return Buffer.concat([decipher.update(Buffer.from(data, "base64")), decipher.final()]);
}

export function decryptText(token: string | null | undefined): string | null {
  return token ? decrypt(token).toString("utf8") : null;
}
