import "server-only";
import { createHash } from "node:crypto";
import { and, asc, desc, eq, gt, gte, inArray, isNull, lt, lte, or, sql, type SQL } from "drizzle-orm";
import { db, schema } from "@/db";
import type { SessionPayload } from "@/lib/session";
import { todayISO } from "@/lib/format";
import type { AppointmentStatusValue } from "@/lib/agenda";
import type { ScheduleBlock, ScheduleBlockInput } from "@/lib/schedule-blocks";
import { countRows, type Page } from "./paging";

const b = schema.scheduleBlocks;
const a = schema.appointments;
const pr = schema.professionals;

type Tx = Parameters<Parameters<typeof db.transaction>[0]>[0];

const columns = {
  id: b.id,
  professionalId: b.professionalId,
  kind: b.kind,
  description: b.description,
  startDate: b.startDate,
  endDate: b.endDate,
  startMin: b.startMin,
  endMin: b.endMin,
};

/** Ainda vão acontecer: são os clientes que precisam ser avisados. */
const PENDING: AppointmentStatusValue[] = ["agendado", "confirmado"];

/** Bloqueios que tocam o período (datas incluídas). Com profissional: os dele e os de todos. */
export async function blocksBetween(
  runner: Pick<Tx, "select">,
  companyId: string,
  from: string,
  to: string,
  professionalId?: string,
): Promise<ScheduleBlock[]> {
  return runner
    .select(columns)
    .from(b)
    .where(
      and(
        eq(b.companyId, companyId),
        lte(b.startDate, to),
        gte(b.endDate, from),
        professionalId ? or(isNull(b.professionalId), eq(b.professionalId, professionalId)) : undefined,
      ),
    )
    .orderBy(asc(b.startDate), asc(b.startMin), asc(b.id));
}

type Span = { startDate: SQL; endDate: SQL; startMin: SQL; endMin: SQL };

/** O agendamento cai no trecho bloqueado de algum dia do período? Vale para dia inteiro e parte do dia. */
function touches(s: Span): SQL {
  const from = sql`("appointments"."starts_at" at time zone 'America/Sao_Paulo')`;
  const to = sql`("appointments"."ends_at" at time zone 'America/Sao_Paulo')`;
  return sql`exists (
    select 1 from generate_series(greatest(${s.startDate}, ${from}::date)::timestamp, least(${s.endDate}, ${to}::date)::timestamp, interval '1 day') as d(day)
    where ${from} < d.day + coalesce(${s.endMin}, 1440) * interval '1 minute'
      and ${to} > d.day + coalesce(${s.startMin}, 0) * interval '1 minute')`;
}

function spanOf(v: Pick<ScheduleBlock, "startDate" | "endDate" | "startMin" | "endMin">): Span {
  return {
    startDate: sql`${v.startDate}::date`,
    endDate: sql`${v.endDate}::date`,
    startMin: sql`${v.startMin}::int`,
    endMin: sql`${v.endMin}::int`,
  };
}

export type BlockedAppointment = {
  id: string;
  /** Muda se o agendamento mudar de horário, profissional ou cliente: a confirmação vale para o que foi mostrado. */
  key: string;
  customerName: string;
  customerPhone: string | null;
  professionalName: string;
  startsAt: Date;
};

/** Clientes marcados, ainda por atender, dentro do bloqueio. */
export async function appointmentsInBlock(
  runner: Pick<Tx, "select">,
  companyId: string,
  block: Pick<ScheduleBlock, "professionalId" | "startDate" | "endDate" | "startMin" | "endMin">,
): Promise<BlockedAppointment[]> {
  const rows = await runner
    .select({
      id: a.id,
      customerId: a.customerId,
      customerName: a.customerName,
      customerPhone: a.customerPhone,
      professionalId: a.professionalId,
      professionalName: pr.name,
      startsAt: a.startsAt,
      endsAt: a.endsAt,
    })
    .from(a)
    .innerJoin(pr, eq(pr.id, a.professionalId))
    .where(
      and(
        eq(a.companyId, companyId),
        inArray(a.status, PENDING),
        gt(a.endsAt, new Date()),
        block.professionalId ? eq(a.professionalId, block.professionalId) : undefined,
        touches(spanOf(block)),
      ),
    )
    .orderBy(asc(a.startsAt), asc(a.id));
  return rows.map(({ customerId, professionalId, endsAt, ...x }) => ({
    ...x,
    key: createHash("sha256")
      .update(JSON.stringify([x.id, x.startsAt, endsAt, professionalId, customerId, x.customerName]))
      .digest("hex")
      .slice(0, 32),
  }));
}

function listWhere(companyId: string, past: boolean) {
  const today = todayISO();
  return and(eq(b.companyId, companyId), past ? lt(b.endDate, today) : gte(b.endDate, today));
}

export async function countScheduleBlocks(companyId: string, past: boolean) {
  return countRows(b, listWhere(companyId, past));
}

/** Atuais e futuros do mais próximo para o mais distante; passados, do mais recente para o mais antigo. */
export async function listScheduleBlocks(companyId: string, past: boolean, page: Page) {
  const span: Span = { startDate: sql`${b.startDate}`, endDate: sql`${b.endDate}`, startMin: sql`${b.startMin}`, endMin: sql`${b.endMin}` };
  return db
    .select({
      ...columns,
      professionalName: pr.name,
      booked: sql<number>`(select count(*)::int from "appointments"
        where "appointments"."company_id" = ${b.companyId}
          and "appointments"."status" in ('agendado', 'confirmado')
          and "appointments"."ends_at" > now()
          and (${b.professionalId} is null or "appointments"."professional_id" = ${b.professionalId})
          and ${touches(span)})`,
    })
    .from(b)
    .leftJoin(pr, eq(pr.id, b.professionalId))
    .where(listWhere(companyId, past))
    .orderBy(...(past ? [desc(b.endDate), desc(b.id)] : [asc(b.startDate), asc(b.id)]))
    .limit(page.limit)
    .offset(page.offset);
}

export async function getScheduleBlock(companyId: string, id: string): Promise<ScheduleBlock | null> {
  const [row] = await db.select(columns).from(b).where(and(eq(b.companyId, companyId), eq(b.id, id)));
  return row ?? null;
}

export type SaveBlockResult =
  | { status: "saved"; id: string }
  | { status: "not_found" | "professional_not_found" }
  /** Nada foi gravado: `appointments` são só os novos ou alterados; `keys`, todos do período, para confirmar. */
  | { status: "conflicts"; appointments: BlockedAppointment[]; keys: string[] };

/**
 * Cria (id = null) ou altera um bloqueio. Se houver clientes marcados no período que não estejam em
 * `seen` (as `key` que a tela já mostrou), devolve os que faltam sem gravar. Os agendamentos nunca são alterados.
 * Trava os profissionais atingidos, como saveAppointment: um horário marcado ao mesmo tempo ou aparece
 * aqui, ou já encontra o bloqueio gravado.
 */
export async function saveScheduleBlock(
  session: Pick<SessionPayload, "companyId" | "userId">,
  id: string | null,
  input: ScheduleBlockInput,
  seen: readonly string[] = [],
): Promise<SaveBlockResult> {
  const { companyId, userId } = session;
  return db.transaction(async (tx) => {
    const locked = await tx
      .select({ id: pr.id })
      .from(pr)
      .where(and(eq(pr.companyId, companyId), input.professionalId ? eq(pr.id, input.professionalId) : undefined))
      .orderBy(asc(pr.id))
      .for("no key update");
    if (input.professionalId && locked.length === 0) return { status: "professional_not_found" };

    let current: ScheduleBlock | undefined;
    if (id) {
      [current] = await tx
        .select(columns)
        .from(b)
        .where(and(eq(b.companyId, companyId), eq(b.id, id)))
        .for("update");
      if (!current) return { status: "not_found" };
    }

    // Ao alterar, quem já estava no período antigo não é novidade.
    const known = new Set(seen);
    if (current) for (const x of await appointmentsInBlock(tx, companyId, current)) known.add(x.key);
    const appointments = await appointmentsInBlock(tx, companyId, input);
    const unseen = appointments.filter((x) => !known.has(x.key));
    if (unseen.length > 0) return { status: "conflicts", appointments: unseen, keys: appointments.map((x) => x.key) };

    if (id) {
      await tx.update(b).set(input).where(and(eq(b.companyId, companyId), eq(b.id, id)));
      return { status: "saved", id };
    }
    const [row] = await tx.insert(b).values({ ...input, companyId, createdBy: userId }).returning({ id: b.id });
    return { status: "saved", id: row.id };
  });
}

export async function deleteScheduleBlock(companyId: string, id: string) {
  await db.delete(b).where(and(eq(b.companyId, companyId), eq(b.id, id)));
}
