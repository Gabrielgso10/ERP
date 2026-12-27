import { createHash, randomInt } from "node:crypto";

/** Sem 0/O, 1/I/L nem U: o código é copiado à mão de um papel. */
const ALPHABET = "23456789ABCDEFGHJKMNPQRSTVWXYZ";
const GROUPS = 7;
const GROUP_SIZE = 4;

/** Código de recuperação: 28 caracteres sorteados (mais de 128 bits), em grupos de 4. */
export function newRecoveryCode(): string {
  return Array.from({ length: GROUPS }, () => Array.from({ length: GROUP_SIZE }, () => ALPHABET[randomInt(ALPHABET.length)]).join("")).join("-");
}

/**
 * O que vai para o banco. SHA-256 simples basta: o código é sorteado e longo demais para ser
 * adivinhado, ao contrário de uma senha. Aceita minúsculas, espaços e traços a mais ou a menos.
 */
export function recoveryCodeHash(code: string): string {
  return createHash("sha256").update(code.toUpperCase().replace(/[^A-Z0-9]/g, "")).digest("hex");
}
