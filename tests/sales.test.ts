import { describe, expect, it } from "vitest";
import { computeTotals, expectedCash, lineTotalCents, saleInputSchema, validateSale } from "@/lib/sales";

describe("lineTotalCents", () => {
  it("multiplica quantidade inteira", () => expect(lineTotalCents("3.000", 250)).toBe(750));
  it("multiplica quantidade em KG e arredonda", () => {
    expect(lineTotalCents("0.350", 2990)).toBe(1047); // 1046,5 -> 1047
    expect(lineTotalCents("1.5", 1000)).toBe(1500);
  });
});

describe("computeTotals", () => {
  const lines = [
    { quantity: "2", unitPriceCents: 500 },
    { quantity: "1", unitPriceCents: 3000 },
  ];
  it("soma, desconta e calcula troco", () => {
    const t = computeTotals(lines, 500, [{ method: "dinheiro", amountCents: 5000 }]);
    expect(t).toEqual({
      subtotalCents: 4000,
      discountCents: 500,
      totalCents: 3500,
      paidCents: 5000,
      changeCents: 1500,
      remainingCents: 0,
    });
  });
  it("mostra quanto falta", () => {
    expect(computeTotals(lines, 0, [{ method: "pix", amountCents: 1000 }]).remainingCents).toBe(3000);
  });
});

describe("validateSale", () => {
  const lines = [{ quantity: "1", unitPriceCents: 1000 }];
  it("aceita pagamento exato", () => expect(validateSale(lines, 0, [{ method: "pix", amountCents: 1000 }])).toBeNull());
  it("aceita pagamento dividido", () =>
    expect(
      validateSale(lines, 0, [
        { method: "pix", amountCents: 400 },
        { method: "dinheiro", amountCents: 1000 },
      ]),
    ).toBeNull());
  it("exige item", () => expect(validateSale([], 0, [])).toMatch(/item/));
  it("exige pagamento", () => expect(validateSale(lines, 0, [])).toMatch(/forma de pagamento/));
  it("recusa pagamento menor", () =>
    expect(validateSale(lines, 0, [{ method: "dinheiro", amountCents: 900 }])).toMatch(/menor/));
  it("recusa troco em cartão", () =>
    expect(validateSale(lines, 0, [{ method: "cartao_credito", amountCents: 2000 }])).toMatch(/Troco/));
  it("recusa desconto maior que o total", () =>
    expect(validateSale(lines, 1500, [{ method: "pix", amountCents: 0 }])).toMatch(/desconto/i));
  it("aceita venda zerada por desconto sem pagamento", () => expect(validateSale(lines, 1000, [])).toBeNull());
});

describe("expectedCash", () => {
  it("calcula a gaveta", () =>
    expect(
      expectedCash({ openingCents: 10000, suprimentosCents: 5000, sangriasCents: 3000, cashReceivedCents: 20000, changeCents: 1500 }),
    ).toBe(30500));
});

describe("saleInputSchema", () => {
  const id = "0b9a6f3e-1c2d-4e5f-8a9b-0c1d2e3f4a5b";
  it("normaliza quantidades e valores", () => {
    const r = saleInputSchema.parse({
      items: [{ kind: "product", id, quantity: "0,5", shownPriceCents: 700 }],
      discountCents: "1,50",
      payments: [{ method: "pix", amountCents: 1000 }],
    });
    expect(r.items[0].quantity).toBe("0.500");
    expect(r.discountCents).toBe(150);
    expect(r.customerId).toBeNull();
  });
  it("exige o preço que estava na tela", () => {
    expect(saleInputSchema.safeParse({ items: [{ kind: "product", id, quantity: "1" }], payments: [] }).success).toBe(false);
  });
  it("recusa quantidade zero e id inválido", () => {
    expect(saleInputSchema.safeParse({ items: [{ kind: "product", id, quantity: "0", shownPriceCents: 700 }], payments: [] }).success).toBe(false);
    expect(saleInputSchema.safeParse({ items: [{ kind: "product", id: "x", quantity: "1", shownPriceCents: 700 }], payments: [] }).success).toBe(false);
  });
});
