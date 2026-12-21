/** Limites de tentativa de login (contra força bruta). */
export const LOGIN_LIMITS = {
  windowMinutes: 15,
  /** Erros seguidos no mesmo e-mail antes de bloquear. */
  maxPerEmail: 5,
  /** Erros do mesmo IP (vários e-mails) antes de bloquear. */
  maxPerIp: 30,
};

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
