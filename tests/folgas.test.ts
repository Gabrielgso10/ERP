import { describe, expect, it } from "vitest";
import { freeSlots, formatTime } from "@/lib/agenda";
import {
  blockInterval,
  blockLabel,
  blockPeriod,
  blocksOn,
  easterSunday,
  findBlock,
  holidayOn,
  holidaysOf,
  isCalendarDate,
  scheduleBlockInputSchema,
  upcomingHolidays,
  type ScheduleBlock,
} from "@/lib/schedule-blocks";

const ANA = "11111111-1111-4111-8111-111111111111";
const BIA = "22222222-2222-4222-8222-222222222222";
const block = (o: Partial<ScheduleBlock>): ScheduleBlock => ({
  id: "x", professionalId: ANA, kind: "ferias", description: null, startDate: "2027-01-05", endDate: "2027-01-20", startMin: null, endMin: null, ...o,
});

describe("bloqueios da agenda", () => {
  it("inclui o primeiro e o último dia, só para quem está de folga", () => {
    const b = [block({})];
    for (const [day, n] of [["2027-01-04", 0], ["2027-01-05", 1], ["2027-01-20", 1], ["2027-01-21", 0]] as const) {
      expect(blocksOn(b, ANA, day), day).toHaveLength(n);
    }
    expect(blocksOn(b, BIA, "2027-01-10")).toHaveLength(0);
    expect(blocksOn([block({ professionalId: null })], BIA, "2027-01-10")).toHaveLength(1);
  });

  it("parte do dia: encostar pode, sobrepor não, e vale em cada dia do período", () => {
    const b = [block({ startMin: 840, endMin: 960 })];
    expect(findBlock(b, ANA, "2027-01-06", { startMin: 780, endMin: 840 })).toBeNull();
    expect(findBlock(b, ANA, "2027-01-06", { startMin: 960, endMin: 990 })).toBeNull();
    expect(findBlock(b, ANA, "2027-01-06", { startMin: 830, endMin: 850 })).not.toBeNull();
    expect(findBlock(b, ANA, "2027-01-20", { startMin: 900, endMin: 930 })).not.toBeNull();
  });

  it("atendimento que passa da meia-noite encontra a folga do dia seguinte", () => {
    const b = [block({ startDate: "2027-01-06", endDate: "2027-01-06" })];
    expect(findBlock(b, ANA, "2027-01-05", { startMin: 1410, endMin: 1470 })).not.toBeNull();
    expect(findBlock(b, ANA, "2027-01-05", { startMin: 1380, endMin: 1440 })).toBeNull();
  });

  it("tira os horários bloqueados da sugestão", () => {
    const busy = [blockInterval(block({ startMin: 570, endMin: 630 }))];
    expect(freeSlots([{ startMin: 540, endMin: 660 }], busy, 30, 15).map(formatTime)).toEqual(["09:00", "10:30"]);
    expect(freeSlots([{ startMin: 540, endMin: 660 }], [blockInterval(block({}))], 30)).toEqual([]);
  });

  it("textos", () => {
    expect(blockLabel(block({}))).toBe("Férias");
    expect(blockLabel(block({ kind: "feriado", description: "Natal" }))).toBe("Feriado: Natal");
    expect(blockLabel(block({ kind: "outro", description: "Curso" }))).toBe("Curso");
    expect(blockPeriod(block({}))).toBe("05/01/2027 a 20/01/2027");
    expect(blockPeriod(block({ endDate: "2027-01-05", startMin: 840, endMin: 960 }))).toBe("05/01/2027, das 14:00 às 16:00");
  });
});

describe("feriados", () => {
  it("calcula a Páscoa", () => {
    expect([2024, 2025, 2026, 2027, 2038].map(easterSunday)).toEqual(["2024-03-31", "2025-04-20", "2026-04-05", "2027-03-28", "2038-04-25"]);
  });

  it("feriados de 2027, com os dez nacionais e os móveis", () => {
    const all = holidaysOf(2027);
    expect(all.filter((h) => h.national)).toHaveLength(10);
    expect(holidayOn("2027-02-09")).toMatchObject({ name: "Carnaval", national: false });
    expect(holidayOn("2027-03-26")?.name).toBe("Sexta-feira Santa");
    expect(holidayOn("2027-05-27")?.name).toBe("Corpus Christi");
    expect(holidayOn("2027-05-28")).toBeNull();
  });

  it("os próximos atravessam o ano e incluem hoje", () => {
    expect(upcomingHolidays("2026-12-25", 2).map((h) => h.date)).toEqual(["2026-12-25", "2027-01-01"]);
    expect(upcomingHolidays("2026-12-28", 1)[0].date).toBe("2027-01-01");
  });
});

describe("validação da folga", () => {
  const base = { professionalId: ANA, kind: "folga", startDate: "2027-01-05", endDate: "2027-01-05" };
  const errors = (o: object) => {
    const r = scheduleBlockInputSchema.safeParse({ ...base, ...o });
    return r.success ? [] : r.error.issues.map((i) => i.path[0]);
  };

  it("vazio fecha para todos, mas o campo ausente é recusado", () => {
    expect(scheduleBlockInputSchema.parse({ ...base, professionalId: "" }).professionalId).toBeNull();
    expect(errors({ professionalId: undefined })).toEqual(["professionalId"]);
    expect(errors({ professionalId: "abc" })).toEqual(["professionalId"]);
  });

  it("recusa datas e horários impossíveis", () => {
    expect(isCalendarDate("2027-02-29")).toBe(false);
    expect(errors({ startDate: "2027-02-31", endDate: "2027-03-02" })).toContain("startDate");
    expect(errors({ endDate: "2027-01-04" })).toEqual(["endDate"]);
    expect(errors({ endDate: "2028-01-05" })).toEqual([]);
    expect(errors({ endDate: "2028-01-06" })).toEqual(["endDate"]);
    expect(errors({ partial: "on", startTime: "16:00", endTime: "14:00" })).toEqual(["endTime"]);
    expect(errors({ partial: "on" })).toEqual(["startTime", "endTime"]);
    expect(errors({ kind: "outro" })).toEqual(["description"]);
  });

  it("sem 'parte do dia', ignora horários enviados", () => {
    expect(scheduleBlockInputSchema.parse({ ...base, startTime: "14:00", endTime: "16:00" })).toMatchObject({ startMin: null, endMin: null });
  });
});
