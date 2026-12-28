"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { and, eq, gte, inArray, lt, ne } from "drizzle-orm";
import { db, schema } from "@/db";
import { requireAgenda } from "@/server/agenda-guard";
import { AgendaError, BlockedError, changeAppointmentStatus, saveAppointment } from "@/server/agenda";
import { formToObject, zodErrors, type FormState } from "@/lib/validators";
import {
  APPOINTMENT_STATUSES,
  BLOCKING_STATUSES,
  appointmentInputSchema,
  freeSlots,
  toLocal,
  weekdayOf,
  type AppointmentStatusValue,
} from "@/lib/agenda";
import { dayRange } from "@/lib/format";
import { isUuid } from "@/lib/ids";
import { blockInterval, blockLabel, blockPeriod, isCalendarDate } from "@/lib/schedule-blocks";
import { blocksBetween } from "@/server/schedule-blocks";

export async function saveAppointmentAction(id: string | null, _prev: FormState, form: FormData): Promise<FormState> {
  const { session } = await requireAgenda();
  const values = formToObject(form);
  const serviceIds = form.getAll("serviceIds").map(String);
  const parsed = appointmentInputSchema.safeParse({ ...values, serviceIds });
  const keep = { ...values, serviceIds: serviceIds.join(",") };
  if (!parsed.success) return { errors: zodErrors(parsed.error), values: keep };
  if (id && !isUuid(id)) return { message: "Agendamento não encontrado", values: keep };

  let savedId: string;
  try {
    savedId = (await saveAppointment(session, id, parsed.data)).id;
  } catch (err) {
    if (err instanceof AgendaError) return { message: err.message, values: keep };
    throw err;
  }
  revalidatePath("/agenda", "layout");
  revalidatePath("/painel");
  redirect(id ? `/agenda/${savedId}` : `/agenda?data=${parsed.data.date}`);
}

/** `blocked`: o horário cai em folga ou feriado. Para seguir, a tela confirma e devolve o mesmo texto em `confirmedBlock`. */
export async function changeStatusAction(
  id: string,
  to: string,
  confirmedBlock?: string,
): Promise<{ ok: boolean; message?: string; blocked?: string }> {
  const { session } = await requireAgenda();
  if (!isUuid(id) || !APPOINTMENT_STATUSES.some((s) => s.value === to)) return { ok: false, message: "Inválido" };
  try {
    await changeAppointmentStatus(session.companyId, id, to as AppointmentStatusValue, confirmedBlock ?? null);
  } catch (err) {
    if (err instanceof BlockedError) return { ok: false, message: err.message, blocked: err.message };
    if (err instanceof AgendaError) return { ok: false, message: err.message };
    throw err;
  }
  revalidatePath("/agenda", "layout");
  revalidatePath("/painel");
  return { ok: true };
}

/** Horários livres do profissional no dia (para sugerir no formulário). */
export async function freeSlotsAction(input: {
  professionalId: string;
  date: string;
  durationMin: number;
  excludeId?: string | null;
}): Promise<{ slots: number[]; worksThatDay: boolean; blocks: string[] }> {
  const { session } = await requireAgenda();
  const range = isCalendarDate(input.date) ? dayRange(input.date) : null;
  if (!range || !isUuid(input.professionalId)) return { slots: [], worksThatDay: false, blocks: [] };
  const companyId = session.companyId;
  const ph = schema.professionalHours;
  const a = schema.appointments;
  const [blocks, hours, busy] = await Promise.all([
    blocksBetween(db, companyId, input.date, input.date, input.professionalId),
    db
      .select({ startMin: ph.startMin, endMin: ph.endMin })
      .from(ph)
      .where(
        and(eq(ph.companyId, companyId), eq(ph.professionalId, input.professionalId), eq(ph.weekday, weekdayOf(input.date))),
      ),
    db
      .select({ startsAt: a.startsAt, endsAt: a.endsAt })
      .from(a)
      .where(
        and(
          eq(a.companyId, companyId),
          eq(a.professionalId, input.professionalId),
          inArray(a.status, BLOCKING_STATUSES),
          gte(a.endsAt, range.from),
          lt(a.startsAt, range.to),
          input.excludeId && isUuid(input.excludeId) ? ne(a.id, input.excludeId) : undefined,
        ),
      ),
  ]);
  const busyMin = busy.map((b) => {
    const s = toLocal(b.startsAt);
    const e = toLocal(b.endsAt);
    return {
      startMin: s.date === input.date ? s.minutes : 0,
      endMin: e.date === input.date ? e.minutes : 24 * 60,
    };
  });
  const duration = Math.min(Math.max(Math.round(input.durationMin) || 30, 5), 12 * 60);
  return {
    slots: freeSlots(hours, [...busyMin, ...blocks.map(blockInterval)], duration),
    worksThatDay: hours.length > 0,
    blocks: blocks.map((b) => `${blockLabel(b)} (${blockPeriod(b)})`),
  };
}
