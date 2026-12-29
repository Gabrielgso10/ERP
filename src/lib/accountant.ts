import { addMonths, monthEnd, monthStart } from "./finance";
import { todayISO } from "./format";

/** Regras do arquivo mensal do contador sem acesso a banco (testáveis). */

const MONTHS_LISTED = 24;

export type AccountantMonth = {
  /** AAAA-MM. */
  month: string;
  from: string;
  to: string;
  /** O mês ainda não terminou. */
  partial: boolean;
};

/** Lê ?mes=AAAA-MM. Sem valor, o mês passado (o que o contador costuma pedir). Nulo se inválido ou futuro. */
export function resolveMonth(value: string | undefined, today = todayISO()): AccountantMonth | null {
  const month = value || addMonths(monthStart(today), -1).slice(0, 7);
  if (!/^20\d{2}-(0[1-9]|1[0-2])$/.test(month) || month > today.slice(0, 7)) return null;
  const from = `${month}-01`;
  return { month, from, to: monthEnd(from), partial: month === today.slice(0, 7) };
}

const monthFmt = new Intl.DateTimeFormat("pt-BR", { timeZone: "UTC", month: "long", year: "numeric" });

/** "Dezembro de 2026". */
export function monthLabel(month: string): string {
  const text = monthFmt.format(new Date(`${month}-01T00:00:00Z`));
  return text[0].toUpperCase() + text.slice(1);
}

export function monthOptions(today = todayISO()): { value: string; label: string }[] {
  return Array.from({ length: MONTHS_LISTED }, (_, i) => {
    const value = addMonths(monthStart(today), -i).slice(0, 7);
    return { value, label: monthLabel(value) + (i === 0 ? " (até hoje)" : "") };
  });
}

/**
 * Divide o total da venda entre os itens na proporção de cada um. Arredonda o acumulado,
 * então a soma dos itens é sempre igual ao total, sem sobrar nem faltar centavo.
 */
export function splitNet(itemCents: number[], totalCents: number): number[] {
  const subtotal = itemCents.reduce((a, b) => a + b, 0);
  let gross = 0;
  let given = 0;
  return itemCents.map((cents) => {
    gross += cents;
    const until = subtotal ? Math.round((gross * totalCents) / subtotal) : 0;
    const net = until - given;
    given = until;
    return net;
  });
}

/** Nome para usar em arquivo: "Padaria São João" -> "padaria-sao-joao". */
export function fileSlug(name: string): string {
  return (
    name
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "")
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .slice(0, 40)
      .replace(/^-|-$/g, "") || "empresa"
  );
}
