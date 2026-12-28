/** Aviso de vencimento do certificado A1: 30, 15 e 5 dias antes, e depois de vencido. */
export type CertWarning = { level: "info" | "atencao" | "urgente" | "vencido"; days: number; text: string };

const DAY = 24 * 60 * 60 * 1000;

/**
 * Dias que faltam contados pelo calendário de Brasília, para "vence hoje" valer o dia inteiro.
 * `validTo` é o instante do fim da validade gravado do próprio certificado.
 */
export function daysUntil(validTo: Date, now: Date): number {
  const day = (d: Date) => Date.parse(d.toLocaleDateString("en-CA", { timeZone: "America/Sao_Paulo" }));
  return Math.round((day(validTo) - day(now)) / DAY);
}

export function certificateWarning(validTo: Date | null, now = new Date()): CertWarning | null {
  if (!validTo) return null;
  const date = validTo.toLocaleDateString("pt-BR", { timeZone: "America/Sao_Paulo" });
  if (validTo.getTime() <= now.getTime()) {
    return { level: "vencido", days: daysUntil(validTo, now), text: `O certificado digital venceu em ${date}. A emissão de notas está parada até enviar um certificado novo.` };
  }
  const days = daysUntil(validTo, now);
  if (days > 30) return null;
  const when = days <= 0 ? "vence hoje" : days === 1 ? "vence amanhã" : `vence em ${days} dias (${date})`;
  const level = days <= 5 ? "urgente" : days <= 15 ? "atencao" : "info";
  return { level, days, text: `O certificado digital ${when}. Sem ele, as notas param de sair: providencie a renovação com a certificadora e envie o novo arquivo.` };
}
