import { onlyDigits } from "./format";

/**
 * Aniversário do cliente. Datas em ISO (AAAA-MM-DD) no fuso da empresa.
 * Quem nasceu em 29/02 comemora em 28/02 nos anos que não são bissextos.
 */
export type BirthdayInfo = {
  /** Próximo aniversário (hoje, se for hoje). */
  nextDate: string;
  /** Dias até o próximo aniversário (0 = hoje). */
  inDays: number;
  /** Idade que a pessoa completa no próximo aniversário. */
  turning: number;
  /** Idade atual. */
  age: number;
};

function isLeap(y: number) {
  return (y % 4 === 0 && y % 100 !== 0) || y % 400 === 0;
}

function utc(y: number, m: number, d: number) {
  if (m === 2 && d === 29 && !isLeap(y)) d = 28;
  return Date.UTC(y, m - 1, d);
}

export function birthdayInfo(birthDate: string | null | undefined, today: string): BirthdayInfo | null {
  if (!birthDate || !/^\d{4}-\d{2}-\d{2}$/.test(birthDate)) return null;
  const [by, bm, bd] = birthDate.split("-").map(Number);
  const [ty, tm, td] = today.split("-").map(Number);
  const todayMs = Date.UTC(ty, tm - 1, td);
  let year = ty;
  let next = utc(year, bm, bd);
  if (next < todayMs) next = utc(++year, bm, bd);
  const inDays = Math.round((next - todayMs) / 86_400_000);
  const turning = year - by;
  return {
    nextDate: new Date(next).toISOString().slice(0, 10),
    inDays,
    turning,
    age: inDays === 0 ? turning : turning - 1,
  };
}

/** Texto curto: "Hoje!", "Amanhã", "em 5 dias", "em 12/03". */
export function birthdayLabel(info: BirthdayInfo): string {
  if (info.inDays === 0) return "Hoje!";
  if (info.inDays === 1) return "Amanhã";
  if (info.inDays <= 30) return `em ${info.inDays} dias`;
  const [, m, d] = info.nextDate.split("-");
  return `em ${d}/${m}`;
}

/** Aniversariantes dos próximos `days` dias (0 = só hoje), do mais próximo ao mais distante. */
export function upcomingBirthdays<T extends { birthDate: string | null }>(rows: T[], today: string, days: number) {
  return rows
    .map((row) => ({ row, info: birthdayInfo(row.birthDate, today) }))
    .filter((x): x is { row: T; info: BirthdayInfo } => !!x.info && x.info.inDays <= days)
    .sort((a, b) => a.info.inDays - b.info.inDays);
}

/**
 * Link do WhatsApp (wa.me, gratuito) com mensagem pronta. Telefone brasileiro sem
 * DDI ganha o 55 na frente. Sem telefone válido, retorna null.
 */
export function whatsappLink(phone: string | null | undefined, message: string): string | null {
  let d = onlyDigits(phone);
  if (d.length < 10) return null;
  if (d.length <= 11) d = "55" + d;
  return `https://wa.me/${d}?text=${encodeURIComponent(message)}`;
}

export function birthdayMessage(customerName: string, companyName: string): string {
  const first = customerName.trim().split(/\s+/)[0] ?? customerName;
  return `Feliz aniversário, ${first}! Toda a equipe da ${companyName} deseja um dia incrível pra você. 🎉`;
}
