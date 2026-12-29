import { addMonths, monthEnd, monthStart, sumBy } from "./finance";
import { ratearDesconto } from "./fiscal/emissor";
import { splitSaleTotals } from "./fiscal/venda";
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

type Line = { kind: "product" | "service"; totalCents: number };

/**
 * Quanto da venda é mercadoria e quanto é serviço, e o valor líquido de cada item. É a mesma conta da nota
 * (splitSaleTotals). Se a nota já foi emitida, vale o valor dela, para o arquivo fechar com o fiscal;
 * `mismatch` avisa quando a diferença é maior do que o arredondamento explica (aí fica o valor da venda).
 */
export function splitActivities(lines: Line[], totalCents: number, issued: { nfce?: number; nfse?: number } = {}) {
  const { product, service } = splitSaleTotals({ items: lines, discountCents: sumBy(lines, (l) => l.totalCents) - totalCents });
  let goodsCents = product.net;
  const fromNote = issued.nfce ?? (issued.nfse === undefined ? undefined : totalCents - issued.nfse);
  if (
    fromNote !== undefined &&
    Math.abs(fromNote - goodsCents) <= lines.length &&
    fromNote >= 0 && fromNote <= product.gross &&
    totalCents - fromNote >= 0 && totalCents - fromNote <= service.gross
  ) {
    goodsCents = fromNote;
  }
  const servicesCents = totalCents - goodsCents;
  // Dentro de cada atividade, o desconto dela é dividido entre os itens dela, como na NFC-e.
  const net = new Array<number>(lines.length).fill(0);
  for (const [kind, discount] of [["product", product.gross - goodsCents], ["service", service.gross - servicesCents]] as const) {
    const at = lines.flatMap((l, i) => (l.kind === kind ? [i] : []));
    ratearDesconto(at.map((i) => lines[i].totalCents), discount).forEach((d, k) => (net[at[k]] = lines[at[k]].totalCents - d));
  }
  const mismatch = (issued.nfce !== undefined && issued.nfce !== goodsCents) || (issued.nfse !== undefined && issued.nfse !== servicesCents);
  return { goodsCents, servicesCents, net, mismatch };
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
