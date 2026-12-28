/**
 * Confere as chaves do servidor (AUTH_SECRET e FISCAL_SECRET). Sem dependências de servidor:
 * também é usado no proxy.ts.
 */
const MIN_LENGTH = 16;

/** Os textos de exemplo do repositório são públicos: usados como chave, não protegem nada. */
export function isExampleSecret(value: string): boolean {
  return /troque|changeme|chave-secreta/i.test(value);
}

/** Problema da chave, ou null se ela serve. Em desenvolvimento o texto de exemplo é aceito. */
export function secretProblem(name: string, value: string | undefined, production = process.env.NODE_ENV === "production"): string | null {
  if (!value || value.length < MIN_LENGTH) return `${name} não definido (mínimo ${MIN_LENGTH} caracteres). Veja .env.example.`;
  if (production && isExampleSecret(value)) {
    return `${name} ainda está com o texto de exemplo. Gere uma chave com: openssl rand -base64 32`;
  }
  return null;
}
