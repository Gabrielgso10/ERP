import { describe, expect, it } from "vitest";
import {
  adjustSchema,
  allocateExtras,
  averageCostCents,
  buildPayables,
  isLowStock,
  landedUnitCosts,
  margin,
  priceForMargin,
  purchaseInputSchema,
  purchaseTotals,
  recipeCost,
  receiveSchema,
  scaleRecipe,
  suggestedPurchaseQty,
} from "@/lib/stock";

const uuid = "11111111-1111-4111-8111-111111111111";

describe("custo médio", () => {
  it("pondera estoque atual e entrada", () => {
    // 10 kg a R$ 4,00 + 10 kg a R$ 5,00 = R$ 4,50
    expect(averageCostCents("10.000", 400, "10.000", 500)).toBe(450);
  });
  it("estoque zerado ou negativo assume o custo da entrada", () => {
    expect(averageCostCents("0", 400, "5", 520)).toBe(520);
    expect(averageCostCents("-3", 400, "5", 520)).toBe(520);
  });
  it("frações de quilo", () => {
    expect(averageCostCents("0.500", 1000, "1.500", 2000)).toBe(1750);
  });
});

describe("frete e desconto", () => {
  it("rateia proporcional e fecha o total exato", () => {
    const out = allocateExtras([1000, 2000, 3000], 100, 0);
    expect(out.reduce((a, b) => a + b, 0)).toBe(6100);
    expect(out).toEqual([1017, 2033, 3050]);
  });
  it("desconto reduz", () => {
    const out = allocateExtras([1000, 1000, 1000], 0, 100);
    expect(out.reduce((a, b) => a + b, 0)).toBe(2900);
  });
  it("custo unitário final por item", () => {
    // 50 kg a 4,00 (200,00) + frete 10,00 = 4,20/kg
    expect(landedUnitCosts([{ quantity: "50", totalCents: 20000 }], 1000, 0)).toEqual([420]);
  });
  it("totais da compra e desconto maior que a compra", () => {
    expect(purchaseTotals([{ quantity: "2.5", unitCostCents: 1000 }], 500, 0)).toMatchObject({ subtotalCents: 2500, totalCents: 3000, error: null });
    expect(purchaseTotals([{ quantity: "1", unitCostCents: 1000 }], 0, 2000).error).toBeTruthy();
  });
});

describe("margem e ficha técnica", () => {
  it("margem sobre o preço e markup sobre o custo", () => {
    expect(margin(1000, 400)).toEqual({ profitCents: 600, marginPct: 60, markupPct: 150 });
    expect(margin(0, 400).marginPct).toBeNull();
    expect(priceForMargin(400, 60)).toBe(1000);
  });
  it("custo da receita e por unidade", () => {
    // 1 kg farinha a 4,20 + 20 g fermento a 28,00/kg = 4,20 + 0,56 = 4,76; rende 1,6 kg
    const c = recipeCost(
      [
        { quantity: "1.000", costCents: 420 },
        { quantity: "0.020", costCents: 2800 },
      ],
      "1.600",
    );
    expect(c).toEqual({ batchCostCents: 476, unitCostCents: 298 });
  });
  it("escala a receita pelo número de receitas", () => {
    expect(scaleRecipe([{ quantity: "0.020" }, { quantity: "1.000" }], "2.5").map((l) => l.consumed)).toEqual(["0.050", "2.500"]);
  });
});

describe("estoque mínimo e sugestão de compra", () => {
  it("detecta estoque baixo", () => {
    expect(isLowStock({ stockQty: "5", minStock: "5" })).toBe(true);
    expect(isLowStock({ stockQty: "6", minStock: "5" })).toBe(false);
    expect(isLowStock({ stockQty: "0", minStock: "0" })).toBe(false);
    // Vendeu mais do que havia: avisa mesmo sem mínimo.
    expect(isLowStock({ stockQty: "-2", minStock: "0" })).toBe(true);
  });
  it("sugere chegar ao dobro do mínimo, arredondando unidades inteiras", () => {
    expect(suggestedPurchaseQty("3", "12", "UN")).toBe("21.000");
    expect(suggestedPurchaseQty("2.5", "5", "KG")).toBe("7.500");
    expect(suggestedPurchaseQty("0.5", "1", "UN")).toBe("2.000");
    expect(suggestedPurchaseQty("-2", "0", "UN")).toBe("2.000");
    expect(suggestedPurchaseQty("4", "0", "UN")).toBe("0.000");
  });
});

describe("contas a pagar da compra", () => {
  it("parcelas a cada N dias com o resto na primeira", () => {
    expect(buildPayables(10000, "2027-01-10", 3, 28)).toEqual([
      { installment: 1, dueDate: "2027-01-10", amountCents: 3334 },
      { installment: 2, dueDate: "2027-02-07", amountCents: 3333 },
      { installment: 3, dueDate: "2027-03-07", amountCents: 3333 },
    ]);
  });
  it("a prazo exige o primeiro vencimento", () => {
    expect(receiveSchema.safeParse({ receivedDate: "2026-12-18", payment: "prazo" }).success).toBe(false);
    expect(receiveSchema.safeParse({ receivedDate: "2026-12-18", payment: "avista" }).success).toBe(true);
  });
});

describe("validações", () => {
  it("pedido precisa de itens com quantidade positiva", () => {
    expect(purchaseInputSchema.safeParse({ orderDate: "2026-12-18", items: [] }).success).toBe(false);
    const ok = purchaseInputSchema.parse({ orderDate: "2026-12-18", freight: "10,00", items: [{ productId: uuid, quantity: "2,5", unitCost: "4,20" }] });
    expect(ok.items[0]).toEqual({ productId: uuid, quantity: "2.500", unitCost: 420 });
    expect(ok.freight).toBe(1000);
    expect(purchaseInputSchema.safeParse({ orderDate: "2026-12-18", items: [{ productId: uuid, quantity: "0", unitCost: "1" }] }).success).toBe(false);
  });
  it("ajuste: perda sempre tira, correção respeita a direção, observação obrigatória", () => {
    expect(adjustSchema.parse({ reason: "perda", direction: "entrada", quantity: "3", notes: "queimou" }).signed).toBe("-3.000");
    expect(adjustSchema.parse({ reason: "ajuste", direction: "entrada", quantity: "1,5", notes: "achado" }).signed).toBe("1.500");
    expect(adjustSchema.safeParse({ reason: "ajuste", quantity: "1", notes: "" }).success).toBe(false);
  });
});
