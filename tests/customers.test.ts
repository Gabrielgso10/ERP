import { describe, expect, it } from "vitest";
import { birthdayInfo, birthdayLabel, upcomingBirthdays, whatsappLink } from "@/lib/customers";

describe("birthdayInfo", () => {
  it("aniversário hoje", () => {
    expect(birthdayInfo("1990-12-18", "2026-12-18")).toEqual({ nextDate: "2026-12-18", inDays: 0, turning: 36, age: 36 });
  });
  it("aniversário ainda este ano", () => {
    expect(birthdayInfo("1990-12-25", "2026-12-18")).toMatchObject({ nextDate: "2026-12-25", inDays: 7, turning: 36, age: 35 });
  });
  it("aniversário já passou vira o do ano que vem", () => {
    expect(birthdayInfo("2000-01-02", "2026-12-18")).toMatchObject({ nextDate: "2027-01-02", inDays: 15, turning: 27, age: 26 });
  });
  it("29 de fevereiro em ano não bissexto cai em 28/02", () => {
    expect(birthdayInfo("2000-02-29", "2027-02-01")).toMatchObject({ nextDate: "2027-02-28", inDays: 27 });
    expect(birthdayInfo("2000-02-29", "2028-02-01")).toMatchObject({ nextDate: "2028-02-29" });
  });
  it("sem data ou data inválida", () => {
    expect(birthdayInfo(null, "2026-12-18")).toBeNull();
    expect(birthdayInfo("18/12/1990", "2026-12-18")).toBeNull();
  });
});

describe("birthdayLabel", () => {
  it("textos", () => {
    expect(birthdayLabel(birthdayInfo("1990-12-18", "2026-12-18")!)).toBe("Hoje!");
    expect(birthdayLabel(birthdayInfo("1990-12-19", "2026-12-18")!)).toBe("Amanhã");
    expect(birthdayLabel(birthdayInfo("1990-12-23", "2026-12-18")!)).toBe("em 5 dias");
    expect(birthdayLabel(birthdayInfo("1990-03-12", "2026-12-18")!)).toBe("em 12/03");
  });
});

describe("upcomingBirthdays", () => {
  it("filtra e ordena pelos mais próximos", () => {
    const rows = [
      { name: "A", birthDate: "1990-12-25" },
      { name: "B", birthDate: "1985-12-18" },
      { name: "C", birthDate: null },
      { name: "D", birthDate: "1990-06-01" },
    ];
    expect(upcomingBirthdays(rows, "2026-12-18", 7).map((x) => x.row.name)).toEqual(["B", "A"]);
    expect(upcomingBirthdays(rows, "2026-12-18", 0).map((x) => x.row.name)).toEqual(["B"]);
  });
});

describe("whatsappLink", () => {
  it("põe o 55 em número brasileiro", () => {
    expect(whatsappLink("(11) 99999-0000", "Oi")).toBe("https://wa.me/5511999990000?text=Oi");
  });
  it("mantém número que já tem DDI", () => {
    expect(whatsappLink("5511999990000", "a b")).toBe("https://wa.me/5511999990000?text=a%20b");
  });
  it("sem telefone", () => {
    expect(whatsappLink(null, "x")).toBeNull();
    expect(whatsappLink("1234", "x")).toBeNull();
  });
});
