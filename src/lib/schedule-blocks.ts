import { z } from "zod";
import { addDays, formatTime, overlaps, parseTime, type Interval } from "./agenda";

/** Folga, férias e feriado na agenda: regras sem acesso a banco (testáveis). */

export const BLOCK_KINDS = [
  { value: "folga", label: "Folga" },
  { value: "ferias", label: "Férias" },
  { value: "feriado", label: "Feriado" },
  { value: "outro", label: "Outro motivo" },
] as const;

export type BlockKind = (typeof BLOCK_KINDS)[number]["value"];

export type ScheduleBlock = {
  id: string;
  /** null = todos os profissionais (estabelecimento fechado). */
  professionalId: string | null;
  kind: BlockKind;
  description: string | null;
  startDate: string;
  /** Último dia, incluído. */
  endDate: string;
  /** null = dia inteiro. */
  startMin: number | null;
  endMin: number | null;
};

export const DAY_MIN = 24 * 60;

export function isWholeDay(b: Pick<ScheduleBlock, "startMin" | "endMin">): boolean {
  return b.startMin == null || b.endMin == null;
}

/** Trecho bloqueado em cada dia do período, em minutos. */
export function blockInterval(b: Pick<ScheduleBlock, "startMin" | "endMin">): Interval {
  return { startMin: b.startMin ?? 0, endMin: b.endMin ?? DAY_MIN };
}

/** "Feriado: Natal", "Férias", "Curso" (outro motivo mostra só a descrição). */
export function blockLabel(b: Pick<ScheduleBlock, "kind" | "description">): string {
  if (b.kind === "outro") return b.description ?? "Sem atendimento";
  const label = BLOCK_KINDS.find((k) => k.value === b.kind)!.label;
  return b.description ? `${label}: ${b.description}` : label;
}

/** "2026-12-25" -> "25/12/2026" */
export function formatDay(dateISO: string): string {
  return dateISO.split("-").reverse().join("/");
}

export function blockPeriod(b: Pick<ScheduleBlock, "startDate" | "endDate" | "startMin" | "endMin">): string {
  const days = b.startDate === b.endDate ? formatDay(b.startDate) : `${formatDay(b.startDate)} a ${formatDay(b.endDate)}`;
  return isWholeDay(b) ? days : `${days}, das ${formatTime(b.startMin!)} às ${formatTime(b.endMin!)}`;
}

/** Bloqueios que valem para o profissional no dia: os dele e os de todos. */
export function blocksOn<T extends ScheduleBlock>(blocks: T[], professionalId: string, dateISO: string): T[] {
  return blocks.filter(
    (b) => (b.professionalId === null || b.professionalId === professionalId) && b.startDate <= dateISO && dateISO <= b.endDate,
  );
}

/** Primeiro bloqueio que o horário atinge. O atendimento pode passar da meia-noite (endMin > 1440). */
export function findBlock<T extends ScheduleBlock>(blocks: T[], professionalId: string, dateISO: string, slot: Interval): T | null {
  for (let d = 0; d * DAY_MIN < slot.endMin; d++) {
    const local = { startMin: slot.startMin - d * DAY_MIN, endMin: slot.endMin - d * DAY_MIN };
    const hit = blocksOn(blocks, professionalId, addDays(dateISO, d)).find((b) => overlaps(blockInterval(b), local));
    if (hit) return hit;
  }
  return null;
}

/* ------------------------------ feriados ------------------------------ */

/** Domingo de Páscoa (algoritmo gregoriano de Meeus/Jones/Butcher). */
export function easterSunday(year: number): string {
  const a = year % 19;
  const b = Math.floor(year / 100);
  const c = year % 100;
  const d = Math.floor(b / 4);
  const e = b % 4;
  const f = Math.floor((b + 8) / 25);
  const g = Math.floor((b - f + 1) / 3);
  const h = (19 * a + b - d - g + 15) % 30;
  const i = Math.floor(c / 4);
  const k = c % 4;
  const l = (32 + 2 * e + 2 * i - h - k) % 7;
  const m = Math.floor((a + 11 * h + 22 * l) / 451);
  const month = Math.floor((h + l - 7 * m + 114) / 31);
  const day = ((h + l - 7 * m + 114) % 31) + 1;
  return `${year}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
}

/** `national` falso: não é feriado nacional (depende da cidade ou do estado), mas muitos fecham. */
export type Holiday = { date: string; name: string; national: boolean };

/** Feriados nacionais do ano, mais Carnaval e Corpus Christi. Os da cidade a empresa cadastra. */
export function holidaysOf(year: number): Holiday[] {
  const easter = easterSunday(year);
  const fixed = (md: string, name: string) => ({ date: `${year}-${md}`, name, national: true });
  return [
    fixed("01-01", "Confraternização Universal"),
    { date: addDays(easter, -47), name: "Carnaval", national: false },
    { date: addDays(easter, -2), name: "Sexta-feira Santa", national: true },
    fixed("04-21", "Tiradentes"),
    fixed("05-01", "Dia do Trabalho"),
    { date: addDays(easter, 60), name: "Corpus Christi", national: false },
    fixed("09-07", "Independência do Brasil"),
    fixed("10-12", "Nossa Senhora Aparecida"),
    fixed("11-02", "Finados"),
    fixed("11-15", "Proclamação da República"),
    fixed("11-20", "Consciência Negra"),
    fixed("12-25", "Natal"),
  ].sort((x, y) => x.date.localeCompare(y.date));
}

export function holidayOn(dateISO: string): Holiday | null {
  return holidaysOf(Number(dateISO.slice(0, 4))).find((h) => h.date === dateISO) ?? null;
}

/** Os próximos feriados a partir da data, incluída. */
export function upcomingHolidays(fromISO: string, count = 6): Holiday[] {
  const year = Number(fromISO.slice(0, 4));
  return [...holidaysOf(year), ...holidaysOf(year + 1)].filter((h) => h.date >= fromISO).slice(0, count);
}

/* --------------------------- validação do envio --------------------------- */

const MAX_DAYS = 366;

/** Data de calendário de verdade (recusa 31/02). */
export function isCalendarDate(v: string | undefined): v is string {
  if (!v || !/^\d{4}-\d{2}-\d{2}$/.test(v)) return false;
  const d = new Date(`${v}T12:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === v;
}

const day = z.string().refine(isCalendarDate, "Data inválida");

export const scheduleBlockInputSchema = z
  .object({
    /** Vazio = todos. O campo precisa vir: esquecê-lo não pode fechar a agenda inteira. */
    professionalId: z
      .string("Escolha quem não atende")
      .regex(/^([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})?$/i, "Inválido")
      .transform((v) => v || null),
    kind: z.enum(["folga", "ferias", "feriado", "outro"], "Escolha o motivo"),
    description: z
      .string()
      .trim()
      .max(80, "Use até 80 letras")
      .optional()
      .transform((v) => v || null),
    startDate: day,
    endDate: day,
    partial: z
      .string()
      .optional()
      .transform((v) => v === "on"),
    startTime: z.string().optional(),
    endTime: z.string().optional(),
  })
  .transform((v, ctx) => {
    const fail = (path: string, message: string) => ctx.addIssue({ code: "custom", path: [path], message });
    if (v.endDate < v.startDate) fail("endDate", "O último dia vem antes do primeiro");
    else if (addDays(v.startDate, MAX_DAYS - 1) < v.endDate) fail("endDate", "Use períodos de até um ano");
    if (v.kind === "outro" && !v.description) fail("description", "Diga o motivo");
    let startMin: number | null = null;
    let endMin: number | null = null;
    if (v.partial) {
      startMin = parseTime(v.startTime);
      endMin = parseTime(v.endTime);
      if (startMin == null) fail("startTime", "Horário inválido");
      if (endMin == null) fail("endTime", "Horário inválido");
      else if (startMin != null && endMin <= startMin) fail("endTime", "O fim vem antes do começo");
    }
    return {
      professionalId: v.professionalId,
      kind: v.kind,
      description: v.description,
      startDate: v.startDate,
      endDate: v.endDate,
      startMin,
      endMin,
    };
  });

export type ScheduleBlockInput = z.output<typeof scheduleBlockInputSchema>;
