import { z } from "zod";
import { parseMoneyToCents, todayISO } from "./format";

/**
 * Regras do financeiro e dos relatórios sem acesso a banco (testáveis).
 * Datas são strings AAAA-MM-DD no fuso de Brasília; valores sempre em centavos.
 */

export const FINANCE_TYPES = [
  { value: "receber", label: "A receber" },
  { value: "pagar", label: "A pagar" },
] as const;
export type FinanceTypeValue = (typeof FINANCE_TYPES)[number]["value"];

export type FinanceStatus = "aberta" | "vence_hoje" | "atrasada" | "paga";

export const FINANCE_STATUS_LABEL: Record<FinanceStatus, string> = {
  aberta: "Em aberto",
  vence_hoje: "Vence hoje",
  atrasada: "Atrasada",
  paga: "Paga",
};

export function financeStatus(entry: { dueDate: string; paidDate: string | null }, today = todayISO()): FinanceStatus {
  if (entry.paidDate) return "paga";
  if (entry.dueDate < today) return "atrasada";
  if (entry.dueDate === today) return "vence_hoje";
  return "aberta";
}

/** Categorias sugeridas (o usuário pode digitar outras; as já usadas também aparecem). */
export const DEFAULT_CATEGORIES: Record<FinanceTypeValue, string[]> = {
  pagar: [
    "Aluguel",
    "Água, luz e internet",
    "Fornecedores / mercadorias",
    "Produtos de uso (salão/barbearia)",
    "Salários e comissões",
    "Impostos (DAS/MEI)",
    "Taxas de cartão",
    "Manutenção",
    "Marketing",
    "Outras despesas",
  ],
  receber: ["Venda a prazo (fiado)", "Pacote / plano", "Encomenda", "Serviço faturado", "Outras receitas"],
};

/* ------------------------------- datas -------------------------------- */

function parts(iso: string) {
  const [y, m, d] = iso.split("-").map(Number);
  return { y, m, d };
}

function pad(n: number) {
  return String(n).padStart(2, "0");
}

export function daysInMonth(year: number, month: number): number {
  return new Date(Date.UTC(year, month, 0)).getUTCDate();
}

/** Soma meses mantendo o dia; se o mês não tem o dia (31/02), usa o último dia do mês. */
export function addMonths(iso: string, months: number): string {
  const { y, m, d } = parts(iso);
  const total = y * 12 + (m - 1) + months;
  const ny = Math.floor(total / 12);
  const nm = (total % 12) + 1;
  return `${ny}-${pad(nm)}-${pad(Math.min(d, daysInMonth(ny, nm)))}`;
}

export function addDaysISO(iso: string, days: number): string {
  const { y, m, d } = parts(iso);
  const dt = new Date(Date.UTC(y, m - 1, d + days));
  return dt.toISOString().slice(0, 10);
}

/** Lista de dias [from, to] inclusive. */
export function eachDay(from: string, to: string, max = 400): string[] {
  const out: string[] = [];
  for (let d = from; d <= to && out.length < max; d = addDaysISO(d, 1)) out.push(d);
  return out;
}

export function monthStart(iso: string): string {
  return iso.slice(0, 8) + "01";
}

export function monthEnd(iso: string): string {
  const { y, m } = parts(iso);
  return `${y}-${pad(m)}-${pad(daysInMonth(y, m))}`;
}

const dateFmt = new Intl.DateTimeFormat("pt-BR", { timeZone: "UTC", day: "2-digit", month: "2-digit", year: "numeric" });
const shortFmt = new Intl.DateTimeFormat("pt-BR", { timeZone: "UTC", day: "2-digit", month: "2-digit" });

export function formatDate(iso: string | null | undefined): string {
  if (!iso) return "—";
  return dateFmt.format(new Date(`${iso}T00:00:00Z`));
}

export function formatDayMonth(iso: string): string {
  return shortFmt.format(new Date(`${iso}T00:00:00Z`));
}

/* ------------------------------ períodos ------------------------------ */

export const PERIOD_PRESETS = [
  { value: "hoje", label: "Hoje" },
  { value: "ontem", label: "Ontem" },
  { value: "7d", label: "Últimos 7 dias" },
  { value: "30d", label: "Últimos 30 dias" },
  { value: "mes", label: "Este mês" },
  { value: "mes_anterior", label: "Mês passado" },
  { value: "ano", label: "Este ano" },
] as const;
export type PeriodPreset = (typeof PERIOD_PRESETS)[number]["value"];

export function presetRange(preset: PeriodPreset, today = todayISO()): { from: string; to: string } {
  switch (preset) {
    case "hoje":
      return { from: today, to: today };
    case "ontem": {
      const y = addDaysISO(today, -1);
      return { from: y, to: y };
    }
    case "7d":
      return { from: addDaysISO(today, -6), to: today };
    case "30d":
      return { from: addDaysISO(today, -29), to: today };
    case "mes":
      return { from: monthStart(today), to: today };
    case "mes_anterior": {
      const prev = addMonths(monthStart(today), -1);
      return { from: prev, to: monthEnd(prev) };
    }
    case "ano":
      return { from: today.slice(0, 4) + "-01-01", to: today };
  }
}

const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;

/**
 * Lê ?periodo=, ?de= e ?ate= da URL. Datas explícitas ganham do atalho.
 * Garante de <= até e limita o intervalo a ~3 anos (evita consultas enormes).
 */
export function resolvePeriod(
  sp: { periodo?: string; de?: string; ate?: string },
  fallback: PeriodPreset = "mes",
  today = todayISO(),
): { from: string; to: string; preset: PeriodPreset | null } {
  let from: string;
  let to: string;
  let preset: PeriodPreset | null = null;
  const valid = (v?: string) => !!v && ISO_DATE.test(v) && !Number.isNaN(Date.parse(v));
  if (valid(sp.de) || valid(sp.ate)) {
    from = valid(sp.de) ? sp.de! : sp.ate!;
    to = valid(sp.ate) ? sp.ate! : from;
  } else {
    preset = PERIOD_PRESETS.some((p) => p.value === sp.periodo) ? (sp.periodo as PeriodPreset) : fallback;
    ({ from, to } = presetRange(preset, today));
  }
  if (from > to) [from, to] = [to, from];
  const minFrom = addDaysISO(to, -1100);
  if (from < minFrom) from = minFrom;
  return { from, to, preset };
}

/* ----------------------------- parcelamento --------------------------- */

/**
 * Divide o valor em N parcelas mensais. Os centavos que sobram vão para a primeira
 * parcela (ex.: R$ 100 em 3x = 33,34 + 33,33 + 33,33). Com `repeat`, cada mês tem o
 * valor cheio (conta fixa: aluguel, internet...).
 */
export function buildInstallments(input: {
  amountCents: number;
  firstDueDate: string;
  count: number;
  mode: "parcelar" | "repetir";
}): { installment: number; dueDate: string; amountCents: number }[] {
  const n = Math.max(1, Math.min(120, Math.floor(input.count)));
  const base = input.mode === "repetir" ? input.amountCents : Math.floor(input.amountCents / n);
  const rest = input.mode === "repetir" ? 0 : input.amountCents - base * n;
  return Array.from({ length: n }, (_, i) => ({
    installment: i + 1,
    dueDate: addMonths(input.firstDueDate, i),
    amountCents: base + (i === 0 ? rest : 0),
  }));
}

/* ----------------------------- fluxo de caixa -------------------------- */

export type CashFlowRow = {
  date: string;
  /** Vendas do PDV (já recebidas). */
  salesCents: number;
  /** Contas a receber recebidas. */
  receivedCents: number;
  /** Contas a pagar pagas. */
  paidCents: number;
  /** Ainda em aberto com vencimento no dia (previsão). */
  toReceiveCents: number;
  toPayCents: number;
  /** Entradas - saídas realizadas no dia. */
  netCents: number;
  /** Saldo realizado acumulado desde o início do período. */
  balanceCents: number;
  /** Saldo acumulado contando também o que está previsto (em aberto). */
  projectedBalanceCents: number;
};

type DayAmount = { date: string; cents: number };

/** Junta as fontes por dia (inclusive dias sem movimento) e calcula os saldos acumulados. */
export function buildCashFlow(
  from: string,
  to: string,
  src: { sales: DayAmount[]; received: DayAmount[]; paid: DayAmount[]; toReceive: DayAmount[]; toPay: DayAmount[] },
): CashFlowRow[] {
  const index = (rows: DayAmount[]) => {
    const m = new Map<string, number>();
    for (const r of rows) m.set(r.date, (m.get(r.date) ?? 0) + r.cents);
    return m;
  };
  const sales = index(src.sales);
  const received = index(src.received);
  const paid = index(src.paid);
  const toReceive = index(src.toReceive);
  const toPay = index(src.toPay);
  let balance = 0;
  let projected = 0;
  return eachDay(from, to).map((date) => {
    const row = {
      date,
      salesCents: sales.get(date) ?? 0,
      receivedCents: received.get(date) ?? 0,
      paidCents: paid.get(date) ?? 0,
      toReceiveCents: toReceive.get(date) ?? 0,
      toPayCents: toPay.get(date) ?? 0,
    };
    const net = row.salesCents + row.receivedCents - row.paidCents;
    balance += net;
    projected += net + row.toReceiveCents - row.toPayCents;
    return { ...row, netCents: net, balanceCents: balance, projectedBalanceCents: projected };
  });
}

export function sumBy<T>(rows: T[], f: (r: T) => number): number {
  return rows.reduce((acc, r) => acc + f(r), 0);
}

/** Variação percentual (null quando não há base de comparação). */
export function percentChange(current: number, previous: number): number | null {
  if (previous === 0) return null;
  return ((current - previous) / previous) * 100;
}

/* ----------------------------- formulários ----------------------------- */

const optText = z
  .string()
  .trim()
  .optional()
  .transform((v) => (v ? v : null));

const requiredMoney = (label: string) =>
  z
    .string()
    .optional()
    .transform((v, ctx) => {
      const c = parseMoneyToCents(v);
      if (c == null || c <= 0) {
        ctx.addIssue({ code: "custom", message: `Informe ${label}` });
        return z.NEVER;
      }
      return c;
    });

const isoDate = (msg: string) => z.string().regex(ISO_DATE, msg);

const paymentMethod = z
  .enum(["dinheiro", "pix", "cartao_debito", "cartao_credito", "outro", ""])
  .optional()
  .transform((v) => (v ? v : null));

const uuidOrNull = z
  .string()
  .optional()
  .transform((v) => (v && /^[0-9a-f-]{36}$/i.test(v) ? v : null));

export const financeEntrySchema = z.object({
  type: z.enum(["pagar", "receber"], { message: "Tipo inválido" }),
  description: z.string().trim().min(2, "Informe a descrição").max(200),
  category: optText.pipe(z.string().max(80).nullable()),
  counterparty: optText.pipe(z.string().max(120).nullable()),
  customerId: uuidOrNull,
  amount: requiredMoney("o valor"),
  dueDate: isoDate("Informe o vencimento"),
  notes: optText.pipe(z.string().max(1000).nullable()),
  /** Só na criação. */
  mode: z.enum(["unica", "parcelar", "repetir"]).optional().default("unica"),
  count: z.coerce.number().int().min(1, "Mínimo 1").max(120, "Máximo 120").optional().default(1),
  /** Já foi paga/recebida? (lança direto como quitada) */
  paidNow: z
    .string()
    .optional()
    .transform((v) => v === "on"),
  paidDate: z
    .string()
    .optional()
    .transform((v) => (v && ISO_DATE.test(v) ? v : null)),
  paymentMethod,
});

export type FinanceEntryInput = z.output<typeof financeEntrySchema>;

export const settleSchema = z.object({
  paidDate: isoDate("Informe a data"),
  paidAmount: requiredMoney("o valor pago"),
  paymentMethod,
});

/* ------------------------------- CSV ---------------------------------- */

/** CSV no padrão do Excel brasileiro: separador ";" e BOM para acentos. */
export function toCsv(header: string[], rows: (string | number | null)[][]): string {
  const cell = (v: string | number | null) => {
    const s = v == null ? "" : String(v);
    // Evita que o Excel interprete o texto como fórmula.
    const safe = /^[=+\-@\t\r]/.test(s) && !/^-?\d+(,\d+)?$/.test(s) ? `'${s}` : s;
    return /[;"\n\r]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
  };
  return "\uFEFF" + [header, ...rows].map((r) => r.map(cell).join(";")).join("\r\n") + "\r\n";
}

/** Centavos -> "1234,56" (sem R$, para planilha). */
export function centsToCsv(cents: number): string {
  return (cents / 100).toFixed(2).replace(".", ",");
}
