import { z } from "zod";
import { TIME_ZONE } from "./format";

/**
 * Regras da agenda sem acesso a banco (testáveis).
 * Horários de expediente e de agendamento são tratados em minutos desde a meia-noite,
 * no horário de Brasília (UTC-3, sem horário de verão desde 2019).
 */

export const APPOINTMENT_STATUSES = [
  { value: "agendado", label: "Agendado", className: "bg-sky-100 text-sky-800 border-sky-300" },
  { value: "confirmado", label: "Confirmado", className: "bg-success-100 text-success-800 border-success-300" },
  { value: "atendido", label: "Atendido", className: "bg-slate-200 text-slate-700 border-slate-300" },
  { value: "faltou", label: "Faltou", className: "bg-amber-100 text-amber-800 border-amber-300" },
  { value: "cancelado", label: "Cancelado", className: "bg-red-50 text-red-700 border-red-200 line-through" },
] as const;

export type AppointmentStatusValue = (typeof APPOINTMENT_STATUSES)[number]["value"];

export function statusInfo(status: string) {
  return APPOINTMENT_STATUSES.find((s) => s.value === status) ?? APPOINTMENT_STATUSES[0];
}

/** Status que ocupam o horário do profissional (os demais liberam a vaga). */
export const BLOCKING_STATUSES: AppointmentStatusValue[] = ["agendado", "confirmado", "atendido"];

/**
 * Para quais status cada um pode ir.
 * - Atendido com venda no PDV fica travado (cancele a venda para destravar).
 * - Cancelado é final: para remarcar, crie outro agendamento.
 * - Faltou pode voltar para agendado (ex.: marcou errado).
 */
const TRANSITIONS: Record<AppointmentStatusValue, AppointmentStatusValue[]> = {
  agendado: ["confirmado", "atendido", "faltou", "cancelado"],
  confirmado: ["agendado", "atendido", "faltou", "cancelado"],
  atendido: ["confirmado"],
  faltou: ["agendado"],
  cancelado: [],
};

export function nextStatuses(status: AppointmentStatusValue, hasSale: boolean): AppointmentStatusValue[] {
  if (hasSale) return [];
  return TRANSITIONS[status] ?? [];
}

export function canChangeStatus(from: AppointmentStatusValue, to: AppointmentStatusValue, hasSale: boolean) {
  return nextStatuses(from, hasSale).includes(to);
}

/** Pode ir para o PDV: não foi cobrado e não está cancelado/faltou. */
export function canCharge(status: AppointmentStatusValue, hasSale: boolean) {
  return !hasSale && BLOCKING_STATUSES.includes(status);
}

/** Pode editar horário/serviços: ainda não aconteceu (agendado/confirmado) e não foi cobrado. */
export function canEdit(status: AppointmentStatusValue, hasSale: boolean) {
  return !hasSale && (status === "agendado" || status === "confirmado");
}

/* ------------------------------ horários ------------------------------ */

export const WEEKDAYS = ["Domingo", "Segunda", "Terça", "Quarta", "Quinta", "Sexta", "Sábado"] as const;
export const WEEKDAYS_SHORT = ["dom", "seg", "ter", "qua", "qui", "sex", "sáb"] as const;

/** "09:30" -> 570. Aceita "9:30", "09h30" e "24:00" (fim do dia). */
export function parseTime(input: string | null | undefined): number | null {
  const m = String(input ?? "")
    .trim()
    .match(/^(\d{1,2})[:hH]?(\d{2})?$/);
  if (!m) return null;
  const h = Number(m[1]);
  const min = m[2] == null ? 0 : Number(m[2]);
  if (min > 59) return null;
  const total = h * 60 + min;
  if (total > 24 * 60) return null;
  return total;
}

/** 570 -> "09:30" */
export function formatTime(minutes: number): string {
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  return `${String(h).padStart(2, "0")}:${String(m).padStart(2, "0")}`;
}

const isoDate = /^\d{4}-\d{2}-\d{2}$/;

/** Dia da semana (0 = domingo) de uma data AAAA-MM-DD. */
export function weekdayOf(dateISO: string): number {
  return new Date(`${dateISO}T12:00:00Z`).getUTCDay();
}

/** Soma dias a uma data AAAA-MM-DD. */
export function addDays(dateISO: string, days: number): string {
  const d = new Date(`${dateISO}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

/** Data AAAA-MM-DD + minutos (horário de Brasília) -> instante. */
export function toInstant(dateISO: string, minutes: number): Date {
  const base = new Date(`${dateISO}T00:00:00-03:00`);
  return new Date(base.getTime() + minutes * 60_000);
}

const partsFmt = new Intl.DateTimeFormat("en-CA", {
  timeZone: TIME_ZONE,
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
  hour: "2-digit",
  minute: "2-digit",
  hourCycle: "h23",
});

/** Instante -> { date: AAAA-MM-DD, minutes } no horário de Brasília. */
export function toLocal(d: Date): { date: string; minutes: number } {
  const p = Object.fromEntries(partsFmt.formatToParts(d).map((x) => [x.type, x.value]));
  return { date: `${p.year}-${p.month}-${p.day}`, minutes: Number(p.hour) * 60 + Number(p.minute) };
}

const longDateFmt = new Intl.DateTimeFormat("pt-BR", {
  timeZone: "UTC",
  weekday: "long",
  day: "2-digit",
  month: "long",
});

/** "2026-12-17" -> "quinta-feira, 17 de dezembro" */
export function formatLongDate(dateISO: string): string {
  return longDateFmt.format(new Date(`${dateISO}T12:00:00Z`));
}

export type Interval = { startMin: number; endMin: number };

export function overlaps(a: Interval, b: Interval): boolean {
  return a.startMin < b.endMin && b.startMin < a.endMin;
}

/** O intervalo cabe inteiro dentro de algum trecho do expediente? */
export function fitsWorkingHours(hours: Interval[], slot: Interval): boolean {
  return hours.some((h) => slot.startMin >= h.startMin && slot.endMin <= h.endMin);
}

/** Primeiro conflito entre o novo horário e os agendamentos existentes (ou null). */
export function findConflict<T extends Interval>(existing: T[], slot: Interval): T | null {
  return existing.find((e) => overlaps(e, slot)) ?? null;
}

/**
 * Horários livres de um profissional no dia, de `step` em `step` minutos,
 * onde cabe um atendimento de `durationMin`.
 */
export function freeSlots(hours: Interval[], busy: Interval[], durationMin: number, step = 15): number[] {
  const out: number[] = [];
  const dur = Math.max(durationMin, step);
  for (const h of [...hours].sort((a, b) => a.startMin - b.startMin)) {
    for (let t = h.startMin; t + dur <= h.endMin; t += step) {
      const slot = { startMin: t, endMin: t + dur };
      if (!findConflict(busy, slot)) out.push(t);
    }
  }
  return out;
}

/** Janela visível da grade do dia: do primeiro início ao último fim de expediente, com folga. */
export function dayWindow(intervals: Interval[], fallback: Interval = { startMin: 8 * 60, endMin: 20 * 60 }): Interval {
  if (intervals.length === 0) return fallback;
  const start = Math.min(...intervals.map((i) => i.startMin));
  const end = Math.max(...intervals.map((i) => i.endMin));
  return { startMin: Math.floor(start / 60) * 60, endMin: Math.min(Math.ceil(end / 60) * 60, 24 * 60) };
}

/* --------------------------- expediente (form) --------------------------- */

/**
 * Lê o expediente do formulário: para cada dia `d{0-6}_on`, `d{n}_start`, `d{n}_end`
 * e intervalo opcional `d{n}_break_start`/`d{n}_break_end` (almoço).
 */
export function parseWeekHours(
  form: Record<string, string>,
): { ok: true; hours: { weekday: number; startMin: number; endMin: number }[] } | { ok: false; errors: Record<string, string> } {
  const hours: { weekday: number; startMin: number; endMin: number }[] = [];
  const errors: Record<string, string> = {};
  for (let d = 0; d < 7; d++) {
    if (form[`d${d}_on`] !== "on") continue;
    const start = parseTime(form[`d${d}_start`]);
    const end = parseTime(form[`d${d}_end`]);
    if (start == null || end == null || end <= start) {
      errors[`d${d}`] = `${WEEKDAYS[d]}: horário inválido`;
      continue;
    }
    const bsRaw = form[`d${d}_break_start`]?.trim();
    const beRaw = form[`d${d}_break_end`]?.trim();
    if (bsRaw || beRaw) {
      const bs = parseTime(bsRaw);
      const be = parseTime(beRaw);
      if (bs == null || be == null || be <= bs || bs <= start || be >= end) {
        errors[`d${d}`] = `${WEEKDAYS[d]}: intervalo inválido (precisa ficar dentro do expediente)`;
        continue;
      }
      hours.push({ weekday: d, startMin: start, endMin: bs }, { weekday: d, startMin: be, endMin: end });
    } else {
      hours.push({ weekday: d, startMin: start, endMin: end });
    }
  }
  return Object.keys(errors).length ? { ok: false, errors } : { ok: true, hours };
}

/** Converte os intervalos salvos de volta para o formato do formulário (1 expediente + 1 intervalo por dia). */
export function weekHoursToForm(rows: { weekday: number; startMin: number; endMin: number }[]) {
  return Array.from({ length: 7 }, (_, d) => {
    const day = rows.filter((r) => r.weekday === d).sort((a, b) => a.startMin - b.startMin);
    if (day.length === 0) return { on: false, start: "09:00", end: "18:00", breakStart: "", breakEnd: "" };
    const first = day[0];
    const last = day[day.length - 1];
    return {
      on: true,
      start: formatTime(first.startMin),
      end: formatTime(last.endMin),
      breakStart: day.length > 1 ? formatTime(first.endMin) : "",
      breakEnd: day.length > 1 ? formatTime(day[1].startMin) : "",
    };
  });
}

/* --------------------------- validação do envio --------------------------- */

const uuid = z.string().regex(/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i, "Inválido");

/** O que o formulário de agendamento envia. Preço e duração vêm do cadastro no servidor. */
export const appointmentInputSchema = z
  .object({
    professionalId: uuid.or(z.literal("")).refine((v) => v !== "", "Escolha o profissional"),
    date: z.string().regex(isoDate, "Data inválida"),
    time: z.string().transform((v, ctx) => {
      const m = parseTime(v);
      if (m == null || m >= 24 * 60) {
        ctx.addIssue({ code: "custom", message: "Horário inválido" });
        return z.NEVER;
      }
      return m;
    }),
    customerId: z
      .string()
      .optional()
      .transform((v) => (v ? v : null))
      .pipe(uuid.nullable()),
    customerName: z
      .string()
      .trim()
      .max(120)
      .optional()
      .transform((v) => v ?? ""),
    customerPhone: z
      .string()
      .optional()
      .transform((v) => (v ? v.replace(/\D/g, "") || null : null)),
    serviceIds: z.array(uuid).min(1, "Escolha pelo menos um serviço").max(10, "Serviços demais"),
    /** Duração total em minutos, se quiser ajustar (vazio = soma das durações dos serviços). */
    durationMin: z
      .string()
      .optional()
      .transform((v, ctx) => {
        if (v == null || v.trim() === "") return null;
        const n = Number(v);
        if (!Number.isInteger(n) || n < 5 || n > 12 * 60) {
          ctx.addIssue({ code: "custom", message: "Duração inválida" });
          return z.NEVER;
        }
        return n;
      }),
    notes: z
      .string()
      .trim()
      .max(500)
      .optional()
      .transform((v) => (v ? v : null)),
    /** Permite marcar fora do expediente (encaixe). Nunca permite sobrepor outro agendamento. */
    allowOutsideHours: z
      .string()
      .nullable()
      .optional()
      .transform((v) => v === "on" || v === "true"),
    /** Permite marcar em folga, férias ou feriado (encaixe). Separado do anterior: um não libera o outro. */
    allowBlocked: z
      .string()
      .nullable()
      .optional()
      .transform((v) => v === "on"),
  })
  .superRefine((v, ctx) => {
    if (!v.customerId && v.customerName.length < 2) {
      ctx.addIssue({ code: "custom", path: ["customerName"], message: "Escolha um cliente ou digite o nome" });
    }
  });

export type AppointmentInput = z.output<typeof appointmentInputSchema>;
