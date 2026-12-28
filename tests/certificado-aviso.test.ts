import { describe, expect, it } from "vitest";
import { certificateWarning, daysUntil } from "@/lib/fiscal/certificado-aviso";

// Meio-dia em Brasília (15h UTC) para não depender do fuso da máquina que roda o teste.
const now = new Date("2027-03-10T15:00:00Z");
const at = (iso: string) => new Date(iso);

describe("aviso de vencimento do certificado", () => {
  it("sem certificado ou com mais de 30 dias, nada", () => {
    expect(certificateWarning(null, now)).toBeNull();
    expect(certificateWarning(at("2027-04-10T15:00:00Z"), now)).toBeNull(); // 31 dias
  });

  it("faixas de 30, 15 e 5 dias", () => {
    expect(certificateWarning(at("2027-04-09T20:00:00Z"), now)).toMatchObject({ level: "info", days: 30 });
    expect(certificateWarning(at("2027-03-26T20:00:00Z"), now)).toMatchObject({ level: "info", days: 16 });
    expect(certificateWarning(at("2027-03-25T20:00:00Z"), now)).toMatchObject({ level: "atencao", days: 15 });
    expect(certificateWarning(at("2027-03-16T20:00:00Z"), now)).toMatchObject({ level: "atencao", days: 6 });
    expect(certificateWarning(at("2027-03-15T20:00:00Z"), now)).toMatchObject({ level: "urgente", days: 5 });
  });

  it("amanhã, hoje e vencido", () => {
    expect(certificateWarning(at("2027-03-11T20:00:00Z"), now)?.text).toMatch(/vence amanhã/);
    expect(certificateWarning(at("2027-03-10T23:00:00Z"), now)).toMatchObject({ level: "urgente", days: 0 });
    expect(certificateWarning(at("2027-03-10T23:00:00Z"), now)?.text).toMatch(/vence hoje/);
    const expired = certificateWarning(at("2027-03-08T20:00:00Z"), now);
    expect(expired).toMatchObject({ level: "vencido" });
    expect(expired?.text).toMatch(/venceu em 08\/03\/2027/);
  });

  it("conta os dias pelo calendário de Brasília, não pelo UTC", () => {
    // 23h30 de 10/03 em Brasília já é 11/03 em UTC.
    const late = at("2027-03-11T02:30:00Z");
    expect(daysUntil(at("2027-03-11T14:00:00Z"), late)).toBe(1);
  });
});
