import { describe, expect, it } from "vitest";
import { calculateReceipt } from "@/lib/receipts";

const item = { id: "a", description: "Farinha", unit: "KG", quantity: "3.000", receivedQty: "0.000", totalCents: 1000 };
describe("entradas de compra", () => {
  it("rateia os centavos por acumulado, sem sobras", () => {
    const values = [0, 1, 2].map((n) => calculateReceipt([{ ...item, receivedQty: String(n) }], 0, 0, { a: "1" }));
    expect(values.map((v) => v.amountCents)).toEqual([333, 334, 333]);
    expect(values.map((v) => v.complete)).toEqual([false, false, true]);
  });
  it("respeita itens não entregues, milésimos, frete e desconto", () => {
    const b = { ...item, id: "b", totalCents: 2000 };
    const first = calculateReceipt([item, b], 51, 20, { a: "1,125", b: "0" });
    const last = calculateReceipt([{ ...item, receivedQty: "1.125" }, b], 51, 20, { a: "1.875", b: "3" });
    expect(first.lines).toHaveLength(1);
    expect(first.amountCents! + last.amountCents!).toBe(3031);
    expect(last.complete).toBe(true);
  });
  it.each(["", "0", "-1", "1.001", "1,0001", "x"])("recusa entrada inválida ou acima do saldo: %s", (a) => {
    expect(calculateReceipt([{ ...item, receivedQty: "2" }], 0, 0, { a }).error).toBeTruthy();
  });
});
