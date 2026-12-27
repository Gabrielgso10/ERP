import { expect, it } from "vitest";
import { saleCommissions } from "@/lib/commission";

it("preserva centavos por tipo e não arredonda cada comissão isoladamente", () => {
  const service = { kind: "service" as const, totalCents: 1 };
  const rates = { commissionBps: 5000, productCommissionBps: 10000 };
  const amounts = saleCommissions([service, { kind: "product", totalCents: 2 }, service], 3, rates);
  expect(amounts.map((a) => a.commissionCents)).toEqual([1, 2, 0]);
  expect(saleCommissions([service, service], 2, rates).map((a) => a.commissionCents)).toEqual([1, 0]);
  expect(saleCommissions([service], 0, rates)[0].commissionCents).toBe(0);
});
