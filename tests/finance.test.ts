import { describe, expect, it } from "vitest";
import {
  addMonths,
  buildCashFlow,
  buildInstallments,
  financeEntrySchema,
  financeStatus,
  percentChange,
  presetRange,
  resolvePeriod,
  toCsv,
} from "@/lib/finance";

describe("datas", () => {
  it("soma meses respeitando o fim do mês", () => {
    expect(addMonths("2026-01-31", 1)).toBe("2026-02-28");
    expect(addMonths("2028-01-31", 1)).toBe("2028-02-29");
    expect(addMonths("2026-11-15", 2)).toBe("2027-01-15");
    expect(addMonths("2026-03-10", -3)).toBe("2025-12-10");
  });

  it("atalhos de período", () => {
    expect(presetRange("mes", "2026-12-18")).toEqual({ from: "2026-12-01", to: "2026-12-18" });
    expect(presetRange("mes_anterior", "2026-03-31")).toEqual({ from: "2026-02-01", to: "2026-02-28" });
    expect(presetRange("7d", "2026-12-03")).toEqual({ from: "2026-11-27", to: "2026-12-03" });
    expect(presetRange("ontem", "2027-01-01")).toEqual({ from: "2026-12-31", to: "2026-12-31" });
  });

  it("datas da URL ganham do atalho e são normalizadas", () => {
    expect(resolvePeriod({ periodo: "hoje" }, "mes", "2026-12-18")).toEqual({ from: "2026-12-18", to: "2026-12-18", preset: "hoje" });
    expect(resolvePeriod({ de: "2026-12-10", ate: "2026-12-01" }, "mes", "2026-12-18")).toEqual({ from: "2026-12-01", to: "2026-12-10", preset: null });
    expect(resolvePeriod({ periodo: "xyz" }, "mes", "2026-12-18").preset).toBe("mes");
    expect(resolvePeriod({ de: "lixo" }, "hoje", "2026-12-18").from).toBe("2026-12-18");
  });
});

describe("situação da conta", () => {
  it("calcula atrasada, vence hoje, aberta e paga", () => {
    const today = "2026-12-18";
    expect(financeStatus({ dueDate: "2026-12-17", paidDate: null }, today)).toBe("atrasada");
    expect(financeStatus({ dueDate: "2026-12-18", paidDate: null }, today)).toBe("vence_hoje");
    expect(financeStatus({ dueDate: "2026-12-19", paidDate: null }, today)).toBe("aberta");
    expect(financeStatus({ dueDate: "2026-12-01", paidDate: "2026-12-05" }, today)).toBe("paga");
  });
});

describe("parcelas", () => {
  it("parcelar divide o valor e joga os centavos na 1ª", () => {
    const p = buildInstallments({ amountCents: 10000, firstDueDate: "2026-01-31", count: 3, mode: "parcelar" });
    expect(p.map((x) => x.amountCents)).toEqual([3334, 3333, 3333]);
    expect(p.map((x) => x.dueDate)).toEqual(["2026-01-31", "2026-02-28", "2026-03-31"]);
    expect(p.reduce((s, x) => s + x.amountCents, 0)).toBe(10000);
  });

  it("repetir mantém o valor cheio todo mês", () => {
    const p = buildInstallments({ amountCents: 150000, firstDueDate: "2026-12-05", count: 12, mode: "repetir" });
    expect(p).toHaveLength(12);
    expect(p.every((x) => x.amountCents === 150000)).toBe(true);
    expect(p[11].dueDate).toBe("2027-11-05");
  });
});

describe("fluxo de caixa", () => {
  it("junta as fontes por dia e acumula", () => {
    const rows = buildCashFlow("2026-12-01", "2026-12-03", {
      sales: [{ date: "2026-12-01", cents: 10000 }, { date: "2026-12-03", cents: 5000 }],
      received: [{ date: "2026-12-02", cents: 2000 }],
      paid: [{ date: "2026-12-02", cents: 8000 }],
      toReceive: [{ date: "2026-12-03", cents: 1000 }],
      toPay: [{ date: "2026-12-03", cents: 4000 }],
    });
    expect(rows.map((r) => r.netCents)).toEqual([10000, -6000, 5000]);
    expect(rows.map((r) => r.balanceCents)).toEqual([10000, 4000, 9000]);
    expect(rows.at(-1)!.projectedBalanceCents).toBe(9000 + 1000 - 4000);
  });
});

describe("formulário de conta", () => {
  it("aceita valor brasileiro e exige vencimento", () => {
    const ok = financeEntrySchema.safeParse({ type: "pagar", description: "Aluguel", amount: "1.500,00", dueDate: "2026-12-05" });
    expect(ok.success && ok.data.amount).toBe(150000);
    const bad = financeEntrySchema.safeParse({ type: "pagar", description: "Aluguel", amount: "0", dueDate: "" });
    expect(bad.success).toBe(false);
  });
});

describe("csv", () => {
  it("usa ; e protege contra fórmula", () => {
    const csv = toCsv(["Nome", "Valor"], [["=HYPERLINK()", "-12,50"], ['Pão "francês"; kg', 3]]);
    expect(csv.startsWith("\uFEFF")).toBe(true);
    expect(csv).toContain("'=HYPERLINK();-12,50");
    expect(csv).toContain('"Pão ""francês""; kg";3');
  });

  it("variação percentual", () => {
    expect(percentChange(150, 100)).toBe(50);
    expect(percentChange(10, 0)).toBeNull();
  });
});
