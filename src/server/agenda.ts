import "server-only";
import { and, asc, eq, gte, inArray, lt, ne, sql } from "drizzle-orm";
import { db, schema } from "@/db";
import type { SessionPayload } from "@/lib/session";
import {
  BLOCKING_STATUSES,
  canChangeStatus,
  canEdit,
  findConflict,
  fitsWorkingHours,
  formatTime,
  toInstant,
  toLocal,
  weekdayOf,
  addDays,
  type AppointmentInput,
  type AppointmentStatusValue,
  type Interval,
} from "@/lib/agenda";
import { dayRange } from "@/lib/format";
import { blockLabel, blockPeriod, findBlock } from "@/lib/schedule-blocks";
import { blocksBetween } from "./schedule-blocks";

/** Erro de regra de negócio: a mensagem pode ser mostrada ao usuário. */
export class AgendaError extends Error {}

/** O horário cai em folga ou feriado: a mensagem é o que a pessoa precisa confirmar para seguir. */
export class BlockedError extends AgendaError {}

const a = schema.appointments;
const pr = schema.professionals;
const ph = schema.professionalHours;

type Tx = Parameters<Parameters<typeof db.transaction>[0]>[0];

/* ----------------------------- profissionais ----------------------------- */

export async function listProfessionals(companyId: string, onlyActive = false) {
  return db
    .select()
    .from(pr)
    .where(and(eq(pr.companyId, companyId), onlyActive ? eq(pr.active, true) : undefined))
    .orderBy(asc(pr.name));
}

export async function getProfessional(companyId: string, id: string) {
  const [row] = await db.select().from(pr).where(and(eq(pr.companyId, companyId), eq(pr.id, id))).limit(1);
  if (!row) return null;
  const hours = await db
    .select({ weekday: ph.weekday, startMin: ph.startMin, endMin: ph.endMin })
    .from(ph)
    .where(and(eq(ph.companyId, companyId), eq(ph.professionalId, id)))
    .orderBy(asc(ph.weekday), asc(ph.startMin));
  return { ...row, hours };
}

export async function saveProfessional(
  companyId: string,
  id: string | null,
  values: { name: string; phone: string | null; color: string; active: boolean; commissionBps?: number; productCommissionBps?: number },
  hours: { weekday: number; startMin: number; endMin: number }[],
): Promise<string | null> {
  return db.transaction(async (tx) => {
    let profId = id;
    if (profId) {
      const updated = await tx
        .update(pr)
        .set(values)
        .where(and(eq(pr.companyId, companyId), eq(pr.id, profId)))
        .returning({ id: pr.id });
      if (updated.length === 0) return null;
      await tx.delete(ph).where(and(eq(ph.companyId, companyId), eq(ph.professionalId, profId)));
    } else {
      const [row] = await tx
        .insert(pr)
        .values({ ...values, companyId })
        .returning({ id: pr.id });
      profId = row.id;
    }
    if (hours.length) {
      await tx.insert(ph).values(hours.map((h) => ({ ...h, companyId, professionalId: profId! })));
    }
    return profId;
  });
}

/** Preserva o vínculo dos agendamentos e das vendas diretas, inclusive canceladas. */
export async function deleteOrDeactivateProfessional(companyId: string, id: string) {
  return db.transaction(async (tx) => {
    const target = and(eq(pr.companyId, companyId), eq(pr.id, id));
    // Impede que outra transação grave uma referência entre a conferência e a exclusão.
    const [professional] = await tx.select({ id: pr.id }).from(pr).where(target).for("update");
    if (!professional) return "not_found" as const;

    const [appointment] = await tx.select({ id: a.id }).from(a)
      .where(and(eq(a.companyId, companyId), eq(a.professionalId, id))).limit(1);
    const sales = schema.sales;
    const [sale] = await tx.select({ id: sales.id }).from(sales)
      .where(and(eq(sales.companyId, companyId), eq(sales.professionalId, id))).limit(1);
    if (appointment || sale) {
      await tx.update(pr).set({ active: false }).where(target);
      return "deactivated" as const;
    }
    await tx.delete(pr).where(target);
    return "deleted" as const;
  });
}

/* ------------------------------- agenda do dia ------------------------------- */

export type DayAppointment = {
  id: string;
  professionalId: string;
  customerName: string;
  customerPhone: string | null;
  startMin: number;
  endMin: number;
  status: AppointmentStatusValue;
  totalCents: number;
  saleId: string | null;
  services: string;
};

/** Profissionais ativos, expediente do dia da semana, folgas e agendamentos do dia. */
export async function getDay(companyId: string, dateISO: string) {
  const range = dayRange(dateISO);
  if (!range) return null;
  const weekday = weekdayOf(dateISO);
  const [blocks, professionals, hours, rows] = await Promise.all([
    blocksBetween(db, companyId, dateISO, dateISO),
    db
      .select({ id: pr.id, name: pr.name, color: pr.color, active: pr.active })
      .from(pr)
      .where(eq(pr.companyId, companyId))
      .orderBy(asc(pr.name)),
    db
      .select({ professionalId: ph.professionalId, startMin: ph.startMin, endMin: ph.endMin })
      .from(ph)
      .where(and(eq(ph.companyId, companyId), eq(ph.weekday, weekday)))
      .orderBy(asc(ph.startMin)),
    db
      .select({
        id: a.id,
        professionalId: a.professionalId,
        customerName: a.customerName,
        customerPhone: a.customerPhone,
        startsAt: a.startsAt,
        endsAt: a.endsAt,
        status: a.status,
        totalCents: a.totalCents,
        saleId: a.saleId,
        services: sql<string>`coalesce((select string_agg(s.description, ' + ' order by s.position) from appointment_services s where s.appointment_id = "appointments"."id"), '')`,
      })
      .from(a)
      .where(and(eq(a.companyId, companyId), gte(a.startsAt, range.from), lt(a.startsAt, range.to)))
      .orderBy(asc(a.startsAt)),
  ]);

  const appointments: DayAppointment[] = rows.map((r) => {
    const start = toLocal(r.startsAt);
    const end = toLocal(r.endsAt);
    return {
      id: r.id,
      professionalId: r.professionalId,
      customerName: r.customerName,
      customerPhone: r.customerPhone,
      startMin: start.minutes,
      // Atendimento que passa da meia-noite: corta no fim do dia na grade.
      endMin: end.date === dateISO ? end.minutes : 24 * 60,
      status: r.status,
      totalCents: r.totalCents,
      saleId: r.saleId,
      services: r.services,
    };
  });

  // Inativos só aparecem se tiverem agendamento no dia.
  const withAppt = new Set(appointments.map((x) => x.professionalId));
  return {
    professionals: professionals.filter((p) => p.active || withAppt.has(p.id)),
    hours,
    appointments,
    blocks,
  };
}

export async function getAppointment(companyId: string, id: string) {
  const [row] = await db
    .select({ appt: a, professionalName: pr.name, professionalColor: pr.color, saleNumber: schema.sales.number, saleStatus: schema.sales.status })
    .from(a)
    .innerJoin(pr, eq(pr.id, a.professionalId))
    .leftJoin(schema.sales, eq(schema.sales.id, a.saleId))
    .where(and(eq(a.companyId, companyId), eq(a.id, id)))
    .limit(1);
  if (!row) return null;
  const services = await db
    .select()
    .from(schema.appointmentServices)
    .where(eq(schema.appointmentServices.appointmentId, id))
    .orderBy(asc(schema.appointmentServices.position));
  return { ...row, services };
}

/** Próximos agendamentos e histórico de um cliente. */
export async function listCustomerAppointments(companyId: string, customerId: string, limit = 20) {
  return db
    .select({ id: a.id, startsAt: a.startsAt, status: a.status, professionalName: pr.name, totalCents: a.totalCents })
    .from(a)
    .innerJoin(pr, eq(pr.id, a.professionalId))
    .where(and(eq(a.companyId, companyId), eq(a.customerId, customerId)))
    .orderBy(sql`${a.startsAt} desc`)
    .limit(limit);
}

/* --------------------------- criar / remarcar --------------------------- */

const EXCLUSION_VIOLATION = "23P01";

function isOverlapError(err: unknown) {
  // O drizzle embrulha o erro do pg em `cause`.
  const e = err as { code?: string; cause?: { code?: string } };
  return e?.code === EXCLUSION_VIOLATION || e?.cause?.code === EXCLUSION_VIOLATION;
}

/** Por que o horário cai em folga, férias ou feriado (null = está livre). Chame com o profissional travado. */
async function blockedReason(tx: Tx, companyId: string, prof: { id: string; name: string }, dateISO: string, slot: Interval) {
  const lastDay = addDays(dateISO, Math.floor((slot.endMin - 1) / (24 * 60)));
  const block = findBlock(await blocksBetween(tx, companyId, dateISO, lastDay, prof.id), prof.id, dateISO, slot);
  if (!block) return null;
  return `${block.professionalId ? `${prof.name} não atende neste horário` : "Agenda fechada neste horário"}: ${blockLabel(block)} (${blockPeriod(block)}).`;
}

/**
 * Cria (id = null) ou remarca um agendamento. Busca preço e duração no cadastro,
 * confere expediente e conflito de horário. O banco também barra sobreposição
 * (restrição de exclusão), então duas recepcionistas marcando ao mesmo tempo não
 * conseguem pegar o mesmo horário.
 */
export async function saveAppointment(session: SessionPayload, id: string | null, input: AppointmentInput) {
  const companyId = session.companyId;
  try {
    return await db.transaction(async (tx) => {
      let previous: { professionalId: string; startsAt: Date; endsAt: Date } | null = null;
      if (id) {
        const [current] = await tx
          .select({ status: a.status, saleId: a.saleId, professionalId: a.professionalId, startsAt: a.startsAt, endsAt: a.endsAt })
          .from(a)
          .where(and(eq(a.companyId, companyId), eq(a.id, id)))
          .for("update");
        if (!current) throw new AgendaError("Agendamento não encontrado.");
        if (!canEdit(current.status, !!current.saleId)) {
          throw new AgendaError("Só dá para alterar agendamentos que ainda não foram atendidos, cancelados ou cobrados.");
        }
        previous = current;
      }

      const [prof] = await tx
        .select({ id: pr.id, name: pr.name, active: pr.active })
        .from(pr)
        .where(and(eq(pr.companyId, companyId), eq(pr.id, input.professionalId)))
        // Serializa os agendamentos do mesmo profissional.
        .for("update");
      if (!prof) throw new AgendaError("Profissional não encontrado.");
      if (!prof.active) throw new AgendaError("Este profissional está inativo.");

      let customerName = input.customerName;
      let customerPhone = input.customerPhone;
      if (input.customerId) {
        const [c] = await tx
          .select({ name: schema.customers.name, phone: schema.customers.phone })
          .from(schema.customers)
          .where(and(eq(schema.customers.companyId, companyId), eq(schema.customers.id, input.customerId)));
        if (!c) throw new AgendaError("Cliente não encontrado.");
        customerName = c.name;
        customerPhone = customerPhone ?? c.phone;
      }

      const found = await tx
        .select()
        .from(schema.services)
        .where(
          and(
            eq(schema.services.companyId, companyId),
            eq(schema.services.active, true),
            inArray(schema.services.id, input.serviceIds),
          ),
        );
      const byId = new Map(found.map((s) => [s.id, s]));
      const services = input.serviceIds.map((sid) => {
        const s = byId.get(sid);
        if (!s) throw new AgendaError("Um dos serviços não existe mais ou está inativo.");
        return s;
      });

      const sumDuration = services.reduce((acc, s) => acc + s.durationMin, 0);
      const duration = input.durationMin ?? Math.max(sumDuration, 5);
      const slot = { startMin: input.time, endMin: input.time + duration };
      const startsAt = toInstant(input.date, slot.startMin);
      const endsAt = toInstant(input.date, slot.endMin);

      // Trocar só a observação ou o serviço não pede encaixe de novo: o cliente continua onde já estava.
      const sameSlot =
        previous?.professionalId === prof.id &&
        previous.startsAt.getTime() === startsAt.getTime() &&
        previous.endsAt.getTime() >= endsAt.getTime();
      if (!input.allowBlocked && !sameSlot) {
        const blocked = await blockedReason(tx, companyId, prof, input.date, slot);
        if (blocked) throw new AgendaError(`${blocked} Marque "Encaixar mesmo assim" para agendar.`);
      }

      if (!input.allowOutsideHours) {
        const hours = await tx
          .select({ startMin: ph.startMin, endMin: ph.endMin })
          .from(ph)
          .where(
            and(eq(ph.companyId, companyId), eq(ph.professionalId, prof.id), eq(ph.weekday, weekdayOf(input.date))),
          );
        if (!fitsWorkingHours(hours, slot)) {
          throw new AgendaError(
            hours.length === 0
              ? `${prof.name} não trabalha neste dia. Marque "Encaixe fora do expediente" para agendar mesmo assim.`
              : `Fora do expediente de ${prof.name} (${hours.map((h) => `${formatTime(h.startMin)}-${formatTime(h.endMin)}`).join(", ")}). Marque "Encaixe fora do expediente" para agendar mesmo assim.`,
          );
        }
      }

      const others = await tx
        .select({ id: a.id, startsAt: a.startsAt, endsAt: a.endsAt, customerName: a.customerName })
        .from(a)
        .where(
          and(
            eq(a.companyId, companyId),
            eq(a.professionalId, prof.id),
            inArray(a.status, BLOCKING_STATUSES),
            lt(a.startsAt, endsAt),
            sql`${a.endsAt} > ${startsAt.toISOString()}`,
            id ? ne(a.id, id) : undefined,
          ),
        );
      const conflict = findConflict(
        others.map((o) => ({ ...o, startMin: o.startsAt.getTime(), endMin: o.endsAt.getTime() })),
        { startMin: startsAt.getTime(), endMin: endsAt.getTime() },
      );
      if (conflict) throw new AgendaError(conflictMessage(prof.name, conflict));

      const totalCents = services.reduce((acc, s) => acc + s.priceCents, 0);
      const values = {
        professionalId: prof.id,
        customerId: input.customerId,
        customerName,
        customerPhone,
        startsAt,
        endsAt,
        totalCents,
        notes: input.notes,
      };

      let apptId = id;
      if (apptId) {
        await tx.update(a).set(values).where(and(eq(a.companyId, companyId), eq(a.id, apptId)));
        await tx.delete(schema.appointmentServices).where(eq(schema.appointmentServices.appointmentId, apptId));
      } else {
        const [row] = await tx
          .insert(a)
          .values({ ...values, companyId, createdBy: session.userId })
          .returning({ id: a.id });
        apptId = row.id;
      }
      await tx.insert(schema.appointmentServices).values(
        services.map((s, i) => ({
          companyId,
          appointmentId: apptId!,
          serviceId: s.id,
          description: s.name,
          durationMin: s.durationMin,
          priceCents: s.priceCents,
          position: i,
        })),
      );
      return { id: apptId! };
    });
  } catch (err) {
    if (isOverlapError(err)) throw new AgendaError("Esse horário acabou de ser ocupado. Escolha outro horário.");
    throw err;
  }
}

function conflictMessage(profName: string, c: { startsAt: Date; endsAt: Date; customerName: string }) {
  const s = toLocal(c.startsAt).minutes;
  const e = toLocal(c.endsAt).minutes;
  return `${profName} já tem ${c.customerName} das ${formatTime(s)} às ${formatTime(e)}. Escolha outro horário ou profissional.`;
}

/* -------------------------------- status -------------------------------- */

/**
 * Uma falta que volta a ocupar um horário ainda por vir segue a mesma regra de um agendamento novo: em folga,
 * só com encaixe. `confirmedBlock` é a mensagem do BlockedError que a pessoa confirmou; se a folga mudou
 * depois disso, pergunta de novo. Corrigir a presença de um horário que já passou não pede nada.
 */
export async function changeAppointmentStatus(
  companyId: string,
  id: string,
  to: AppointmentStatusValue,
  confirmedBlock: string | null = null,
) {
  try {
    await db.transaction(async (tx) => {
      const [current] = await tx
        .select({ status: a.status, saleId: a.saleId, professionalId: a.professionalId, startsAt: a.startsAt, endsAt: a.endsAt })
        .from(a)
        .where(and(eq(a.companyId, companyId), eq(a.id, id)))
        .for("update");
      if (!current) throw new AgendaError("Agendamento não encontrado.");
      if (!canChangeStatus(current.status, to, !!current.saleId)) {
        throw new AgendaError(
          current.saleId
            ? "Este atendimento já foi cobrado no PDV. Cancele a venda para alterar."
            : "Não é possível mudar para esse status.",
        );
      }
      const takesSlot = !BLOCKING_STATUSES.includes(current.status) && BLOCKING_STATUSES.includes(to);
      if (takesSlot && current.endsAt > new Date()) {
        const [prof] = await tx
          .select({ id: pr.id, name: pr.name })
          .from(pr)
          .where(and(eq(pr.companyId, companyId), eq(pr.id, current.professionalId)))
          // Mesma trava do agendamento e da folga: um dos dois sempre enxerga o outro.
          .for("update");
        const start = toLocal(current.startsAt);
        const slot = { startMin: start.minutes, endMin: start.minutes + (current.endsAt.getTime() - current.startsAt.getTime()) / 60_000 };
        const blocked = await blockedReason(tx, companyId, prof, start.date, slot);
        if (blocked && blocked !== confirmedBlock) throw new BlockedError(blocked);
      }
      await tx
        .update(a)
        .set({ status: to, canceledAt: to === "cancelado" ? new Date() : null })
        .where(eq(a.id, id));
    });
  } catch (err) {
    // Ex.: "faltou" -> "agendado" num horário que outra pessoa já pegou.
    if (isOverlapError(err)) throw new AgendaError("O horário já foi ocupado por outro agendamento.");
    throw err;
  }
}

/* ---------------------------------- PDV ---------------------------------- */

/** Dados para abrir o PDV já preenchido a partir de um agendamento. */
export async function getAppointmentForCheckout(companyId: string, id: string) {
  const appt = await getAppointment(companyId, id);
  if (!appt) return null;
  return {
    id: appt.appt.id,
    status: appt.appt.status,
    saleId: appt.appt.saleId,
    customerId: appt.appt.customerId,
    customerName: appt.appt.customerName,
    professionalId: appt.appt.professionalId,
    professionalName: appt.professionalName,
    startsAt: appt.appt.startsAt,
    serviceIds: appt.services.map((s) => s.serviceId).filter((x): x is string => !!x),
  };
}

/**
 * Chamado dentro da transação da venda: confere se o agendamento pode ser cobrado,
 * liga a venda a ele e marca como atendido.
 */
export async function linkAppointmentToSale(tx: Tx, companyId: string, appointmentId: string, saleId: string) {
  const [appt] = await tx
    .select({ id: a.id, status: a.status, saleId: a.saleId, professionalId: a.professionalId })
    .from(a)
    .where(and(eq(a.companyId, companyId), eq(a.id, appointmentId)))
    .for("update");
  if (!appt) throw new AgendaError("Agendamento não encontrado.");
  if (appt.saleId) throw new AgendaError("Este atendimento já foi cobrado.");
  if (!BLOCKING_STATUSES.includes(appt.status)) throw new AgendaError("Agendamento cancelado ou com falta não pode ser cobrado.");
  await tx.update(a).set({ saleId, status: "atendido" }).where(eq(a.id, appt.id));
  return { professionalId: appt.professionalId };
}

/** Cancelou a venda: solta o agendamento para poder cobrar de novo. */
export async function unlinkSaleFromAppointment(tx: Tx, companyId: string, saleId: string) {
  await tx.update(a).set({ saleId: null }).where(and(eq(a.companyId, companyId), eq(a.saleId, saleId)));
}

/** Contagem do dia para o painel. */
export async function countToday(companyId: string, dateISO: string) {
  const range = dayRange(dateISO)!;
  const rows = await db
    .select({ status: a.status, n: sql<number>`count(*)::int` })
    .from(a)
    .where(and(eq(a.companyId, companyId), gte(a.startsAt, range.from), lt(a.startsAt, range.to)))
    .groupBy(a.status);
  const by = Object.fromEntries(rows.map((r) => [r.status, r.n])) as Partial<Record<AppointmentStatusValue, number>>;
  return {
    pending: (by.agendado ?? 0) + (by.confirmado ?? 0),
    done: by.atendido ?? 0,
    noShow: by.faltou ?? 0,
  };
}
