import { describe, expect, it } from "vitest";
import {
  addDays,
  appointmentInputSchema,
  canCharge,
  canChangeStatus,
  canEdit,
  dayWindow,
  findConflict,
  fitsWorkingHours,
  formatTime,
  freeSlots,
  nextStatuses,
  parseTime,
  parseWeekHours,
  toInstant,
  toLocal,
  weekHoursToForm,
  weekdayOf,
} from "@/lib/agenda";

describe("horários", () => {
  it("converte texto em minutos e volta", () => {
    expect(parseTime("09:30")).toBe(570);
    expect(parseTime("9h30")).toBe(570);
    expect(parseTime("18")).toBe(1080);
    expect(parseTime("24:00")).toBe(1440);
    expect(parseTime("25:00")).toBeNull();
    expect(parseTime("10:75")).toBeNull();
    expect(parseTime("")).toBeNull();
    expect(formatTime(570)).toBe("09:30");
  });

  it("calcula dia da semana e soma dias", () => {
    expect(weekdayOf("2026-12-17")).toBe(4); // quinta
    expect(addDays("2026-12-31", 1)).toBe("2027-01-01");
    expect(addDays("2026-03-01", -1)).toBe("2026-02-28");
  });

  it("usa o horário de Brasília", () => {
    const d = toInstant("2026-12-17", 9 * 60);
    expect(d.toISOString()).toBe("2026-12-17T12:00:00.000Z");
    expect(toLocal(d)).toEqual({ date: "2026-12-17", minutes: 540 });
    expect(toLocal(new Date("2026-12-18T02:30:00Z"))).toEqual({ date: "2026-12-17", minutes: 23 * 60 + 30 });
  });
});

describe("expediente e conflitos", () => {
  const hours = [
    { startMin: 540, endMin: 720 },
    { startMin: 780, endMin: 1140 },
  ];

  it("confere se cabe no expediente (sem atravessar o almoço)", () => {
    expect(fitsWorkingHours(hours, { startMin: 540, endMin: 600 })).toBe(true);
    expect(fitsWorkingHours(hours, { startMin: 690, endMin: 750 })).toBe(false);
    expect(fitsWorkingHours(hours, { startMin: 1110, endMin: 1170 })).toBe(false);
    expect(fitsWorkingHours([], { startMin: 600, endMin: 630 })).toBe(false);
  });

  it("acha sobreposição, mas permite encostar (fim = início)", () => {
    const busy = [{ startMin: 600, endMin: 660 }];
    expect(findConflict(busy, { startMin: 630, endMin: 690 })).not.toBeNull();
    expect(findConflict(busy, { startMin: 660, endMin: 690 })).toBeNull();
    expect(findConflict(busy, { startMin: 570, endMin: 600 })).toBeNull();
    expect(findConflict(busy, { startMin: 580, endMin: 700 })).not.toBeNull();
  });

  it("lista horários livres para a duração", () => {
    const slots = freeSlots([{ startMin: 540, endMin: 660 }], [{ startMin: 570, endMin: 600 }], 30, 15);
    expect(slots.map(formatTime)).toEqual(["09:00", "10:00", "10:15", "10:30"]);
  });

  it("janela da grade arredonda para horas cheias", () => {
    expect(dayWindow([{ startMin: 550, endMin: 1110 }])).toEqual({ startMin: 540, endMin: 1140 });
    expect(dayWindow([])).toEqual({ startMin: 480, endMin: 1200 });
  });
});

describe("status", () => {
  it("segue as transições permitidas", () => {
    expect(canChangeStatus("agendado", "confirmado", false)).toBe(true);
    expect(canChangeStatus("confirmado", "faltou", false)).toBe(true);
    expect(canChangeStatus("faltou", "agendado", false)).toBe(true);
    expect(canChangeStatus("cancelado", "agendado", false)).toBe(false);
    expect(canChangeStatus("atendido", "cancelado", false)).toBe(false);
  });

  it("trava tudo quando já foi cobrado", () => {
    expect(nextStatuses("atendido", true)).toEqual([]);
    expect(canCharge("atendido", true)).toBe(false);
    expect(canEdit("confirmado", true)).toBe(false);
  });

  it("só cobra o que não foi cancelado nem faltou", () => {
    expect(canCharge("agendado", false)).toBe(true);
    expect(canCharge("atendido", false)).toBe(true);
    expect(canCharge("faltou", false)).toBe(false);
    expect(canCharge("cancelado", false)).toBe(false);
  });
});

describe("expediente do formulário", () => {
  it("separa o almoço em dois intervalos e ignora dias desligados", () => {
    const r = parseWeekHours({
      d2_on: "on",
      d2_start: "09:00",
      d2_end: "19:00",
      d2_break_start: "12:00",
      d2_break_end: "13:00",
      d3_start: "09:00",
      d3_end: "18:00",
    });
    expect(r).toEqual({
      ok: true,
      hours: [
        { weekday: 2, startMin: 540, endMin: 720 },
        { weekday: 2, startMin: 780, endMin: 1140 },
      ],
    });
  });

  it("recusa saída antes da entrada e almoço fora do expediente", () => {
    expect(parseWeekHours({ d1_on: "on", d1_start: "18:00", d1_end: "09:00" }).ok).toBe(false);
    expect(
      parseWeekHours({ d1_on: "on", d1_start: "09:00", d1_end: "18:00", d1_break_start: "08:00", d1_break_end: "10:00" }).ok,
    ).toBe(false);
  });

  it("volta para o formato do formulário", () => {
    const form = weekHoursToForm([
      { weekday: 2, startMin: 540, endMin: 720 },
      { weekday: 2, startMin: 780, endMin: 1140 },
    ]);
    expect(form[2]).toEqual({ on: true, start: "09:00", end: "19:00", breakStart: "12:00", breakEnd: "13:00" });
    expect(form[0].on).toBe(false);
  });
});

describe("appointmentInputSchema", () => {
  const base = {
    professionalId: "11111111-1111-4111-8111-111111111111",
    date: "2026-12-18",
    time: "14:30",
    serviceIds: ["22222222-2222-4222-8222-222222222222"],
  };

  it("aceita cliente sem cadastro com nome", () => {
    const r = appointmentInputSchema.parse({ ...base, customerName: "Ana", customerPhone: "(11) 98888-7777" });
    expect(r.time).toBe(870);
    expect(r.customerId).toBeNull();
    expect(r.customerPhone).toBe("11988887777");
    expect(r.durationMin).toBeNull();
    expect(r.allowOutsideHours).toBe(false);
  });

  it("exige cliente ou nome e pelo menos um serviço", () => {
    expect(appointmentInputSchema.safeParse({ ...base }).success).toBe(false);
    expect(appointmentInputSchema.safeParse({ ...base, customerName: "Ana", serviceIds: [] }).success).toBe(false);
  });

  it("recusa horário e duração inválidos", () => {
    expect(appointmentInputSchema.safeParse({ ...base, customerName: "Ana", time: "25:00" }).success).toBe(false);
    expect(appointmentInputSchema.safeParse({ ...base, customerName: "Ana", durationMin: "2" }).success).toBe(false);
  });
});
