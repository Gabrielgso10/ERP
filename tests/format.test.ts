import { describe, expect, it } from "vitest";
import {
  formatDocument,
  formatMoney,
  formatPhone,
  isValidCnpj,
  isValidCpf,
  parseMoneyToCents,
  parseQuantity,
} from "@/lib/format";

describe("dinheiro", () => {
  it("converte formatos brasileiros para centavos", () => {
    expect(parseMoneyToCents("12,50")).toBe(1250);
    expect(parseMoneyToCents("1.234,56")).toBe(123456);
    expect(parseMoneyToCents("R$ 10")).toBe(1000);
    expect(parseMoneyToCents("7.5")).toBe(750);
    expect(parseMoneyToCents("")).toBeNull();
    expect(parseMoneyToCents("abc")).toBeNull();
    expect(parseMoneyToCents("1,234")).toBeNull();
  });
  it("formata em reais", () => {
    expect(formatMoney(123456).replace(/\s/g, " ")).toBe("R$ 1.234,56");
  });
});

describe("quantidade", () => {
  it("aceita vírgula e até 3 casas", () => {
    expect(parseQuantity("1,5")).toBe("1.500");
    expect(parseQuantity("10")).toBe("10.000");
    expect(parseQuantity("0,1234")).toBeNull();
  });
});

describe("documentos", () => {
  it("valida CPF", () => {
    expect(isValidCpf("529.982.247-25")).toBe(true);
    expect(isValidCpf("111.111.111-11")).toBe(false);
    expect(isValidCpf("529.982.247-24")).toBe(false);
  });
  it("valida CNPJ numérico", () => {
    expect(isValidCnpj("11.222.333/0001-81")).toBe(true);
    expect(isValidCnpj("11.222.333/0001-80")).toBe(false);
  });
  it("valida CNPJ alfanumérico (exemplo oficial da Receita)", () => {
    expect(isValidCnpj("12.ABC.345/01DE-35")).toBe(true);
    expect(isValidCnpj("12.ABC.345/01DE-36")).toBe(false);
  });
  it("formata", () => {
    expect(formatDocument("52998224725")).toBe("529.982.247-25");
    expect(formatDocument("12ABC34501DE35")).toBe("12.ABC.345/01DE-35");
  });
});


describe("telefone", () => {
  it("formata celular e fixo", () => {
    expect(formatPhone("11988887777")).toBe("(11) 98888-7777");
    expect(formatPhone("1133334444")).toBe("(11) 3333-4444");
  });
});

import { dayRange, todayISO } from "@/lib/format";

describe("datas no fuso de Brasília", () => {
  it("todayISO usa o fuso de Brasília", () => {
    expect(todayISO(new Date("2026-12-18T02:00:00Z"))).toBe("2026-12-17");
  });
  it("dayRange cobre o dia local", () => {
    const r = dayRange("2026-12-17")!;
    expect(r.from.toISOString()).toBe("2026-12-17T03:00:00.000Z");
    expect(r.to.toISOString()).toBe("2026-12-18T03:00:00.000Z");
    expect(dayRange("17/12/2026")).toBeNull();
  });
});
