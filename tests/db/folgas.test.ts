/** Folga, férias e feriado contra o banco: bloqueio, encaixe, aviso de clientes marcados e concorrência. */
import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

describe.skipIf(!process.env.DATABASE_URL)("folgas na agenda", async () => {
  const { db, schema: t } = await import("@/db");
  const { eq } = await import("drizzle-orm");
  const { seedCompany, dropCompany } = await import("../matriz/seed");
  const { saveAppointment, getDay, changeAppointmentStatus, BlockedError, deleteOrDeactivateProfessional } = await import("@/server/agenda");
  const { saveScheduleBlock, listScheduleBlocks, appointmentsInBlock } = await import("@/server/schedule-blocks");
  const { appointmentInputSchema, addDays } = await import("@/lib/agenda");
  const { scheduleBlockInputSchema } = await import("@/lib/schedule-blocks");
  const { todayISO } = await import("@/lib/format");
  type Seeded = Awaited<ReturnType<typeof seedCompany>>;

  let c: Seeded, session: Parameters<typeof saveAppointment>[0], otherProf: string;
  const made: string[] = [];
  const day = addDays(todayISO(), 10);

  beforeEach(async () => {
    c = await seedCompany("F");
    made.push(c.companyId);
    session = { companyId: c.companyId, userId: c.owner.id, role: "owner", permissions: null, name: "Dona", ver: 1 } as typeof session;
    const [p] = await db.insert(t.professionals).values({ companyId: c.companyId, name: "Bia" }).returning();
    otherProf = p.id;
    for (let weekday = 0; weekday < 7; weekday++)
      await db.insert(t.professionalHours).values({ companyId: c.companyId, professionalId: p.id, weekday, startMin: 480, endMin: 1200 });
  });
  afterAll(async () => {
    for (const id of made) await dropCompany(id);
  });

  const book = (o: object = {}, id: string | null = null) =>
    saveAppointment(
      session,
      id,
      appointmentInputSchema.parse({ professionalId: c.professional.id, date: day, time: "15:00", customerId: c.customer.id, customerName: "", serviceIds: [c.service.id], ...o }),
    );
  const block = (o: object = {}, seen: string[] = [], id: string | null = null) =>
    saveScheduleBlock(session, id, scheduleBlockInputSchema.parse({ professionalId: c.professional.id, kind: "ferias", startDate: day, endDate: day, ...o }), seen);

  const keysOf = (r: Awaited<ReturnType<typeof block>>) => {
    if (r.status !== "conflicts") throw new Error(r.status);
    return r.keys;
  };

  it("férias bloqueiam só a pessoa; feriado bloqueia todos", async () => {
    expect(await block()).toMatchObject({ status: "saved" });
    await expect(book()).rejects.toThrow(/não atende neste horário: Férias.*Encaixar mesmo assim/);
    await book({ professionalId: otherProf });
    await block({ professionalId: "", kind: "feriado", description: "Aniversário da cidade", startDate: addDays(day, 1), endDate: addDays(day, 1) });
    await expect(book({ professionalId: otherProf, date: addDays(day, 1) })).rejects.toThrow(/Agenda fechada neste horário: Feriado: Aniversário da cidade/);
    expect((await getDay(c.companyId, day))!.blocks).toHaveLength(1);
  });

  it("encaixe em folga é explícito: 'fora do expediente' não libera", async () => {
    await block();
    await expect(book({ allowOutsideHours: "on" })).rejects.toThrow(/Encaixar mesmo assim/);
    await book({ allowBlocked: "on" });
    // E o contrário: liberar a folga não libera o expediente nem dois clientes juntos.
    await expect(book({ allowBlocked: "on" })).rejects.toThrow(/já tem/);
    await block({ professionalId: otherProf });
    await expect(book({ professionalId: otherProf, time: "21:00", allowBlocked: "on" })).rejects.toThrow(/Fora do expediente/);
  });

  it("parte do dia deixa o resto livre", async () => {
    await block({ partial: "on", startTime: "14:00", endTime: "16:00" });
    await expect(book({ time: "15:45" })).rejects.toThrow(/das 14:00 às 16:00/);
    await book({ time: "16:00" });
    await book({ time: "13:30" });
  });

  it("avisa dos clientes marcados sem gravar, e grava depois de mostrados", async () => {
    const { id } = await book();
    const r = await block();
    expect(r).toMatchObject({ status: "conflicts", appointments: [{ id }] });
    expect(await listScheduleBlocks(c.companyId, false, { limit: 50, offset: 0 })).not.toContainEqual(expect.objectContaining({ startDate: day }));

    // Outro cliente marcado entre o aviso e a confirmação: avisa de novo, só dele.
    const second = await book({ time: "17:00" });
    const again = await block({}, keysOf(r));
    expect(again.status === "conflicts" && again.appointments.map((x) => x.id)).toEqual([second.id]);

    expect((await block({}, keysOf(again))).status).toBe("saved");
    const [row] = await db.select({ status: t.appointments.status }).from(t.appointments).where(eq(t.appointments.id, id));
    expect(row.status).toBe("agendado");
    const list = await listScheduleBlocks(c.companyId, false, { limit: 50, offset: 0 });
    expect(list.find((x) => x.startDate === day)?.booked).toBe(2);
  });

  it("não avisa de cancelado, de outro profissional nem de quem fica fora do trecho", async () => {
    const { id } = await book();
    await book({ professionalId: otherProf });
    await book({ time: "16:00" });
    await changeAppointmentStatus(c.companyId, id, "cancelado");
    expect((await block({ partial: "on", startTime: "14:00", endTime: "16:00" })).status).toBe("saved");
    expect(await block({ professionalId: "", kind: "feriado" })).toMatchObject({ status: "conflicts", appointments: [{}, {}] });
  });

  it("dia no horário de Brasília: 23h não vira o dia seguinte", async () => {
    await book({ time: "23:00", durationMin: "30" });
    expect((await block({ startDate: addDays(day, 1), endDate: addDays(day, 1) })).status).toBe("saved");
    expect((await block()).status).toBe("conflicts");
  });

  it("aumentar as férias só avisa de quem é novidade", async () => {
    await book();
    const saved = await block({}, keysOf(await block()));
    if (saved.status !== "saved") throw new Error(saved.status);
    expect((await block({ description: "praia" }, [], saved.id)).status).toBe("saved");
    const next = await book({ date: addDays(day, 1) });
    const r = await block({ endDate: addDays(day, 1) }, [], saved.id);
    expect(r.status === "conflicts" && r.appointments.map((x) => x.id)).toEqual([next.id]);
  });

  it("cliente que já estava marcado: muda a observação sem encaixe, mas não muda de horário", async () => {
    const { id } = await book();
    await block({}, keysOf(await block()));
    await book({ notes: "traz foto" }, id);
    await expect(book({ time: "16:00" }, id)).rejects.toThrow(/Encaixar mesmo assim/);
    await book({ date: addDays(day, 1) }, id);
  });

  it("folga e agendamento ao mesmo tempo: nunca entram os dois sem aviso", async () => {
    for (let i = 0; i < 8; i++) {
      const date = addDays(day, 20 + i);
      const whom = i % 2 ? "" : c.professional.id;
      const tasks = [() => book({ date }), () => block({ professionalId: whom, startDate: date, endDate: date })];
      if (i % 4 > 1) tasks.reverse();
      const results = await Promise.allSettled(tasks.map((f) => f()));
      const [appt, blk] = i % 4 > 1 ? [results[1], results[0]] : results;
      const booked = appt.status === "fulfilled";
      const blocked = blk.status === "fulfilled" && (blk.value as { status: string }).status === "saved";
      expect(booked !== blocked, `rodada ${i}: marcado=${booked} bloqueado=${blocked}`).toBe(true);
    }
  });

  it("confirmação não vale se o mesmo agendamento mudou de horário ou de cliente depois do aviso", async () => {
    const { id } = await book();
    const other = await book({ time: "17:00" });
    const seen = keysOf(await block());
    // Observação e confirmação de presença não mudam o conflito: segue valendo.
    await book({ time: "17:00", notes: "traz foto" }, other.id);
    await changeAppointmentStatus(c.companyId, other.id, "confirmado");
    await book({ time: "16:00" }, id);
    const r = await block({}, seen);
    expect(r).toMatchObject({ status: "conflicts", appointments: [{ id }] });
    await book({ time: "16:00", customerId: "", customerName: "Outra pessoa" }, id);
    const again = await block({}, keysOf(r));
    expect(again).toMatchObject({ status: "conflicts", appointments: [{ id, customerName: "Outra pessoa" }] });
    await book({ professionalId: otherProf, time: "16:00" }, id);
    // Saiu do conflito: o que sobrou já tinha sido mostrado.
    expect((await block({}, keysOf(again))).status).toBe("saved");
  });

  describe("falta que volta a ocupar o horário", () => {
    const missed = async (o: object = {}) => {
      const { id } = await book(o);
      await changeAppointmentStatus(c.companyId, id, "faltou");
      return id;
    };
    const statusOf = async (id: string) => (await db.select({ s: t.appointments.status }).from(t.appointments).where(eq(t.appointments.id, id)))[0].s;
    const back = (id: string, confirmed?: string) => changeAppointmentStatus(c.companyId, id, "agendado", confirmed);
    const reason = async (id: string) => {
      const err = await back(id).then(() => null, (e: Error) => e);
      expect(err).toBeInstanceOf(BlockedError);
      return err!.message;
    };

    it("em folga pede confirmação, e a confirmação vale só para a folga mostrada", async () => {
      const id = await missed();
      const saved = await block();
      if (saved.status !== "saved") throw new Error(saved.status);
      const first = await reason(id);
      expect(first).toMatch(/não atende neste horário: Férias/);
      expect(await statusOf(id)).toBe("faltou");
      await block({ endDate: addDays(day, 3) }, [], saved.id);
      await expect(back(id, first)).rejects.toBeInstanceOf(BlockedError);
      await back(id, await reason(id));
      expect(await statusOf(id)).toBe("agendado");
    });

    it("fora da folga volta direto; a que atravessa a meia-noite também é conferida", async () => {
      const id = await missed();
      await block({ partial: "on", startTime: "16:00", endTime: "18:00" });
      await back(id);
      const late = await missed({ time: "23:45", allowOutsideHours: "on" });
      await block({ startDate: addDays(day, 1), endDate: addDays(day, 1) });
      await reason(late);
    });

    it("corrigir a presença de um horário que já passou não pede encaixe", async () => {
      const past = addDays(todayISO(), -3);
      const id = await missed({ date: past });
      await block({ startDate: past, endDate: past });
      await back(id);
      expect(await statusOf(id)).toBe("agendado");
    });

    it("ao mesmo tempo que a folga é criada ou ampliada: nunca volta sem aviso de um dos lados", async () => {
      for (let i = 0; i < 8; i++) {
        const date = addDays(day, 40 + i * 2);
        const id = await missed({ date });
        let blockId: string | null = null;
        if (i % 2) {
          const s = await block({ startDate: addDays(date, 1), endDate: addDays(date, 1) });
          if (s.status !== "saved") throw new Error(s.status);
          blockId = s.id;
        }
        const tasks = [() => back(id), () => block({ startDate: date, endDate: addDays(date, 1) }, [], blockId)];
        if (i % 4 > 1) tasks.reverse();
        const results = await Promise.allSettled(tasks.map((f) => f()));
        const [status, blk] = i % 4 > 1 ? [results[1], results[0]] : results;
        const returned = status.status === "fulfilled";
        const blocked = blk.status === "fulfilled" && (blk.value as { status: string }).status === "saved";
        expect(returned !== blocked, `rodada ${i}: voltou=${returned} bloqueado=${blocked}`).toBe(true);
      }
    });
  });

  it("excluir o profissional leva as folgas dele", async () => {
    await block({ professionalId: otherProf });
    expect(await deleteOrDeactivateProfessional(c.companyId, otherProf)).toBe("deleted");
    expect(await db.$count(t.scheduleBlocks, eq(t.scheduleBlocks.professionalId, otherProf))).toBe(0);
  });

  it("não alcança outra empresa", async () => {
    const other = await seedCompany("G");
    made.push(other.companyId);
    expect((await block({ professionalId: other.professional.id })).status).toBe("professional_not_found");
    expect((await block({}, [], other.block.id)).status).toBe("not_found");
    // Fechar para todos aqui não fecha lá nem mostra os clientes de lá.
    const closed = { professionalId: null, startDate: todayISO(), endDate: addDays(day, 30), startMin: null, endMin: null };
    expect(JSON.stringify(await appointmentsInBlock(db, c.companyId, closed))).not.toContain(other.marca);
    await block({ professionalId: "", kind: "feriado" });
    expect((await getDay(other.companyId, day))!.blocks).toHaveLength(0);
  });
});
