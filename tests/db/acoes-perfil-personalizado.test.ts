/** Ações do servidor chamadas direto, com perfis personalizados: ver não é operar, cadastrar não é mexer no estoque. */
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { randomUUID } from "node:crypto";

const current = vi.hoisted(() => ({ session: null as unknown }));
const fiscal = vi.hoisted(() => ({ emitForSale: vi.fn(), transmitContingency: vi.fn(), retryUncertain: vi.fn(), contingencyWithNewNumber: vi.fn() }));

vi.mock("server-only", () => ({}));
vi.mock("next/cache", () => ({ revalidatePath: () => {} }));
vi.mock("next/navigation", () => ({
  redirect: (to: string) => {
    throw new Error(`redirect ${to}`);
  },
}));
vi.mock("@/server/auth", async () => {
  const { can } = await import("@/lib/permissions");
  const requireSession = async () => current.session;
  return {
    requireSession,
    requireManager: requireSession,
    requirePermission: async (p: Parameters<typeof can>[1]) => {
      if (!can(current.session as Parameters<typeof can>[0], p)) throw new Error("redirect /painel");
      return current.session;
    },
  };
});
vi.mock("@/server/fiscal/emit", () => ({ ...fiscal, FiscalError: class extends Error {}, cancelDocument: vi.fn(), recordManualCheck: vi.fn() }));

const hasDb = Boolean(process.env.DATABASE_URL);

describe.skipIf(!hasDb)("ações com perfil personalizado", async () => {
  const { db, schema } = await import("@/db");
  const { eq } = await import("drizzle-orm");
  const actions = await import("@/app/(app)/vendas/[id]/fiscal-actions");
  const { saveProduct } = await import("@/app/(app)/produtos/actions");
  const companyId = randomUUID();
  let me = "";
  let mine = "";
  let others = "";
  let mineDoc = "";
  let othersDoc = "";

  const as = (permissions: string[] | null) => {
    current.session = { role: "staff", permissions, userId: me, companyId, name: "Eu", ver: 1 };
  };

  beforeAll(async () => {
    await db.insert(schema.companies).values({ id: companyId, name: "Perfis" });
    const user = async () =>
      (await db.insert(schema.users).values({ companyId, name: "U", email: `u-${randomUUID()}@exemplo.test`, passwordHash: "x", role: "staff" }).returning())[0].id;
    me = await user();
    const colleague = await user();
    const [cash] = await db.insert(schema.cashRegisters).values({ companyId, openingCents: 0 }).returning();
    const sale = async (number: number, userId: string) => {
      const [s] = await db.insert(schema.sales).values({ companyId, number, userId, cashRegisterId: cash.id, subtotalCents: 100, totalCents: 100 }).returning();
      const [d] = await db
        .insert(schema.fiscalDocuments)
        .values({ companyId, saleId: s.id, kind: "nfce", environment: "simulacao", status: "contingencia", series: "1", number, totalCents: 100 })
        .returning();
      return [s.id, d.id];
    };
    [mine, mineDoc] = await sale(1, me);
    [others, othersDoc] = await sale(2, colleague);
  });

  beforeEach(() => {
    vi.clearAllMocks();
    const doc = { status: "autorizado", message: null };
    fiscal.emitForSale.mockResolvedValue(doc);
    fiscal.retryUncertain.mockResolvedValue(doc);
    fiscal.contingencyWithNewNumber.mockResolvedValue(doc);
    fiscal.transmitContingency.mockResolvedValue({ authorized: 1, stillPending: 0, rejected: 0 });
  });

  afterAll(async () => {
    await db.delete(schema.fiscalDocuments).where(eq(schema.fiscalDocuments.companyId, companyId));
    await db.delete(schema.sales).where(eq(schema.sales.companyId, companyId));
    await db.delete(schema.cashRegisters).where(eq(schema.cashRegisters.companyId, companyId));
    await db.delete(schema.stockMovements).where(eq(schema.stockMovements.companyId, companyId));
    await db.delete(schema.products).where(eq(schema.products.companyId, companyId));
    await db.delete(schema.companies).where(eq(schema.companies.id, companyId));
  });

  const operate = (saleId: string, docId: string) => [
    actions.emitDocumentAction(saleId, "nfce"),
    actions.transmitContingencyAction(docId),
    actions.retryUncertainAction(docId),
    actions.contingencyNewNumberAction(docId),
  ];
  const calls = () => Object.values(fiscal).reduce((n, f) => n + f.mock.calls.length, 0);

  it("só faturamento vê, mas não emite, reenvia nem põe em contingência", async () => {
    for (const permissions of [["faturamento"], ["financeiro"], ["relatorios"]]) {
      as(permissions);
      for (const r of await Promise.all([...operate(mine, mineDoc), ...operate(others, othersDoc)])) {
        expect(r.message).toMatch(/não emitir nem reenviar/);
      }
      await expect(actions.transmitContingencyAction()).rejects.toThrow("redirect /painel");
    }
    expect(calls()).toBe(0);
  });

  it("quem vende opera só as notas que alcança; quem cuida das notas e o usuário antigo, todas", async () => {
    as(["vender"]);
    expect((await Promise.all(operate(mine, mineDoc))).every((r) => r.ok)).toBe(true);
    expect(calls()).toBe(4);
    expect((await Promise.all(operate(others, othersDoc))).some((r) => r.ok)).toBe(false);
    expect(calls()).toBe(4);
    for (const permissions of [["notas"], null]) {
      as(permissions);
      expect((await Promise.all(operate(others, othersDoc))).every((r) => r.ok)).toBe(true);
    }
    expect(calls()).toBe(12);
  });

  it("produto sem controle de estoque nasce zerado; com quantidade é recusado", async () => {
    const save = (name: string, stockQty?: string) => {
      const form = new FormData();
      for (const [k, v] of Object.entries({ name, unit: "UN", price: "5,00", sellable: "on", active: "on" })) form.set(k, v);
      if (stockQty) form.set("stockQty", stockQty);
      return saveProduct(null, {}, form);
    };
    const stock = async (name: string) =>
      (await db.select().from(schema.products).where(eq(schema.products.companyId, companyId))).find((p) => p.name === name)?.stockQty;

    as(["produtos"]);
    expect((await save("Recusado", "10")).message).toMatch(/quantidade em estoque/);
    expect(await stock("Recusado")).toBeUndefined();
    await expect(save("Zerado")).rejects.toThrow("redirect /produtos");
    expect(Number(await stock("Zerado"))).toBe(0);

    as(["produtos", "estoque"]);
    await expect(save("Com estoque", "10")).rejects.toThrow("redirect /produtos");
    expect(Number(await stock("Com estoque"))).toBe(10);
  });
});
