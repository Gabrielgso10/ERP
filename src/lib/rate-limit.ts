/** Limites de tentativa de login (contra força bruta). */
export const LOGIN_LIMITS = {
  windowMinutes: 15,
  /** Erros no mesmo e-mail vindos do mesmo endereço antes de bloquear. */
  maxPerEmail: 5,
  /**
   * Erros no mesmo e-mail somando todos os endereços. Maior que o anterior para que alguém de fora,
   * errando a senha de propósito, não tranque o dono para fora do sistema com cinco tentativas.
   */
  maxPerEmailAnywhere: 15,
  /** Erros do mesmo IP (vários e-mails) antes de bloquear. */
  maxPerIp: 30,
};

/** Contas novas pedidas do mesmo endereço por hora. SIGNUP_LIMIT_PER_HOUR muda o limite (testes e treinamentos). */
export function signupLimit(): number {
  const n = Number(process.env.SIGNUP_LIMIT_PER_HOUR);
  return Number.isInteger(n) && n > 0 ? n : 10;
}

/**
 * Endereço do cliente a partir do X-Forwarded-For. Vale o último da lista: é o que o nosso proxy
 * acrescentou; os anteriores o próprio cliente pode inventar. IPv6 conta pela rede /64, porque uma
 * conexão residencial troca de endereço à vontade dentro dela.
 */
export function clientAddress(forwardedFor: string | null): string {
  const ip = forwardedFor?.split(",").pop()?.trim().toLowerCase() ?? "";
  if (!ip) return "local";
  const v4 = ip.match(/^(?:::ffff:)?(\d{1,3}(?:\.\d{1,3}){3})$/);
  if (v4) return v4[1];
  if (!/^[0-9a-f:]+$/.test(ip)) return ip.slice(0, 64);
  const [head, tail] = ip.split("::");
  const left = head ? head.split(":") : [];
  const right = tail ? tail.split(":") : [];
  const groups = tail === undefined ? left : [...left, ...Array(Math.max(0, 8 - left.length - right.length)).fill("0"), ...right];
  return `${groups.slice(0, 4).map((g) => g.replace(/^0+(?=.)/, "")).join(":")}::/64`;
}

/**
 * Quantos minutos faltam de bloqueio, dadas as falhas recentes (já filtradas pela janela).
 * Bloqueia quando chega no limite, até a falha mais antiga da janela "vencer".
 */
export function lockedFor(failures: Date[], max: number, now: Date, windowMinutes = LOGIN_LIMITS.windowMinutes): number {
  if (failures.length < max) return 0;
  const sorted = [...failures].sort((a, b) => b.getTime() - a.getTime());
  // A tentativa que fez chegar ao limite: quando ela sair da janela, libera.
  const pivot = sorted[max - 1];
  const releaseAt = pivot.getTime() + windowMinutes * 60_000;
  return Math.max(0, Math.ceil((releaseAt - now.getTime()) / 60_000));
}
