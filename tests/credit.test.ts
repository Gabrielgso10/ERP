import { describe, expect, it } from "vitest";
import { creditPlan, reminderMessage, validateCredit } from "@/lib/credit";
import { can, LEGACY_STAFF_PERMISSIONS } from "@/lib/permissions";
import { creditAmount, expectedCash, PAYMENT_METHODS, paymentLabel, saleInputSchema, validateSale } from "@/lib/sales";
import { navFor } from "@/lib/config";
import { SEGMENT_VALUES } from "@/lib/segments";

const today = "2027-01-31";
const id = "11111111-1111-4111-8111-111111111111";

describe("crediário", () => {
  it("divide sem perder centavo e respeita o fim do mês", () => {
    const plan = creditPlan(10000, { count: 3, firstDueDate: "2027-01-31" });
    expect(plan.map((p) => p.amountCents)).toEqual([3334, 3333, 3333]);
    expect(plan.map((p) => p.dueDate)).toEqual(["2027-01-31", "2027-02-28", "2027-03-31"]);
  });
  it("exige cliente, parcelas e vencimento possível", () => {
    const ok = { count: 2, firstDueDate: "2027-02-28" };
    expect(validateCredit(1000, ok, id, today)).toBeNull();
    expect(validateCredit(1000, { ...ok, firstDueDate: today }, id, today)).toBeNull();
    expect(validateCredit(1000, ok, null, today)).toMatch(/cliente/);
    expect(validateCredit(1000, null, id, today)).toMatch(/parcelas/);
    expect(validateCredit(1000, { ...ok, firstDueDate: "2027-01-30" }, id, today)).toMatch(/passou/);
    expect(validateCredit(1000, { ...ok, firstDueDate: "2029-01-30" }, id, today)).toMatch(/um ano/);
    expect(validateCredit(1, ok, id, today)).toMatch(/pequeno/);
  });
  it("não gera troco e não vira forma de receber uma conta", () => {
    const lines = [{ quantity: "1", unitPriceCents: 1000 }];
    expect(validateSale(lines, 0, [{ method: "crediario", amountCents: 1500 }])).toMatch(/Troco/);
    expect(validateSale(lines, 0, [{ method: "dinheiro", amountCents: 500 }, { method: "crediario", amountCents: 500 }])).toBeNull();
    expect(creditAmount([{ method: "dinheiro", amountCents: 500 }, { method: "crediario", amountCents: 700 }])).toBe(700);
    expect(PAYMENT_METHODS.map((m) => m.value)).not.toContain("crediario");
    expect(paymentLabel("crediario")).toBe("Crediário");
  });
  it("o PDV não envia parcelas demais nem data que não existe", () => {
    const base = { items: [{ kind: "product" as const, id, quantity: "1", shownPriceCents: 100 }], payments: [] };
    expect(saleInputSchema.safeParse({ ...base, credit: { count: 24, firstDueDate: today } }).success).toBe(true);
    expect(saleInputSchema.safeParse({ ...base, credit: { count: 25, firstDueDate: today } }).success).toBe(false);
    expect(saleInputSchema.safeParse({ ...base, credit: { count: 2, firstDueDate: "2027-02-31" } }).success).toBe(false);
  });
  it("parcela em dinheiro soma no esperado da gaveta", () => {
    const base = { openingCents: 100, suprimentosCents: 0, sangriasCents: 0, cashReceivedCents: 50, changeCents: 10 };
    expect(expectedCash({ ...base, installmentsCashCents: 30 })).toBe(170);
  });
  it("vale para todos os segmentos; quem já era funcionário não ganha o acesso sozinho", () => {
    for (const segment of SEGMENT_VALUES) expect(navFor({ segment }).map((i) => i.href)).toContain("/crediario");
    expect(navFor({ segment: "comercio", modules: ["produtos"] }).map((i) => i.href)).not.toContain("/crediario");
    expect(LEGACY_STAFF_PERMISSIONS).not.toContain("crediario");
    expect(can({ role: "staff", permissions: ["vender"] }, "crediario")).toBe(false);
  });
  it("lembrete traz as parcelas atrasadas", () => {
    expect(reminderMessage("Ana Souza", "Loja", [{ dueDate: "2027-01-10", amountCents: 5000 }])).toMatch(/Olá, Ana![\s\S]*10\/01\/2027: R\$\s50,00/);
  });
});
