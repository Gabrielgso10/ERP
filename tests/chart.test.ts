import { describe, expect, it } from "vitest";
import { niceCeil } from "@/lib/chart";

describe("teto do eixo do gráfico", () => {
  it("arredonda para cima em passos redondos", () => {
    expect(niceCeil(161210)).toBe(200000);
    expect(niceCeil(210000)).toBe(250000);
    expect(niceCeil(510000)).toBe(1000000);
    expect(niceCeil(100000)).toBe(100000);
  });
  it("mês sem venda ainda tem escala", () => {
    expect(niceCeil(0)).toBe(10000);
  });
});
