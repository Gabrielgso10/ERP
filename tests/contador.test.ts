import { describe, expect, it } from "vitest";
import { monthOptions, resolveMonth, splitNet } from "@/lib/accountant";
import { cell, buildXlsx } from "@/lib/xlsx";
import { buildZip } from "@/lib/zip";
import { readZip, sheetRows } from "./support/zip";

describe("arquivo do contador: regras", () => {
  it("divide o desconto entre os itens sem perder nem criar centavo", () => {
    expect(splitNet([1000, 1000, 1000], 1000)).toEqual([333, 334, 333]);
    expect(splitNet([999, 1, 2500], 3150).reduce((a, b) => a + b, 0)).toBe(3150);
    expect(splitNet([1500, 700], 2200)).toEqual([1500, 700]);
    expect(splitNet([0, 0], 0)).toEqual([0, 0]);
    expect(splitNet([1000], 0)).toEqual([0]);
  });

  it("sugere o mês passado e aceita só mês existente que já começou", () => {
    expect(resolveMonth(undefined, "2027-01-05")).toEqual({ month: "2026-12", from: "2026-12-01", to: "2026-12-31", partial: false });
    expect(resolveMonth("2027-01", "2027-01-05")).toEqual({ month: "2027-01", from: "2027-01-01", to: "2027-01-31", partial: true });
    expect(resolveMonth("2028-02", "2028-03-01")?.to).toBe("2028-02-29");
    for (const bad of ["2027-02", "2026-13", "2026-1", "abc", "1999-12"]) expect(resolveMonth(bad, "2027-01-05")).toBeNull();
  });

  it("lista os meses do mais novo para o mais antigo", () => {
    const options = monthOptions("2027-01-05");
    expect(options).toHaveLength(24);
    expect(options.slice(0, 2)).toEqual([
      { value: "2027-01", label: "Janeiro de 2027 (até hoje)" },
      { value: "2026-12", label: "Dezembro de 2026" },
    ]);
  });
});

describe("planilha e ZIP", () => {
  it("guarda os arquivos inteiros, com acento no nome", async () => {
    const files = readZip(await buildZip([{ name: "notas/ação.xml", data: "<a>é</a>" }, { name: "vazio.txt", data: "" }]));
    expect(files.get("notas/ação.xml")!.toString()).toBe("<a>é</a>");
    expect(files.get("vazio.txt")!.length).toBe(0);
  });

  it("grava dinheiro como número, data como data e texto sem virar fórmula", async () => {
    const files = readZip(
      await buildXlsx([
        { name: "Dados", widths: [10, 20], header: true, rows: [["Produto", "Valor"], ["=1+1 & <b>\u0001", cell.money(123456)], [cell.date("2026-12-31"), null]] },
      ]),
    );
    expect(sheetRows(files, "Dados")).toEqual([["Produto", "Valor"], ["=1+1 & <b>", "1234.56"], ["46387", ""]]);
    const xml = files.get("xl/worksheets/sheet1.xml")!.toString();
    expect(xml).not.toContain("<f>");
    expect(xml).toContain("<autoFilter");
  });
});
