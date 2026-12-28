/**
 * Complemento da matriz: referências misturadas. Na matriz, o teste entre empresas troca todos os ids de uma
 * vez, e a primeira conferência que recusa esconde as seguintes. Aqui só um id é de outra empresa.
 * Também cobre as listas sem nome de registro (movimentações, notas, caixas fechados e fluxo de caixa).
 */
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

const auth = vi.hoisted(() => ({ session: null as unknown }));
vi.mock("server-only", () => ({}));
vi.mock("@/server/auth", async (original) => ({ ...(await original<typeof import("@/server/auth")>()), requirePermission: async () => auth.session, requireSession: async () => auth.session }));
vi.mock("next/cache", () => ({ revalidatePath: () => {} }));

describe.skipIf(!process.env.DATABASE_URL)("referências misturadas entre empresas", async () => {
  const { db, schema: t } = await import("@/db");
  const { eq } = await import("drizzle-orm");
  const { seedCompany, snapshot, dropCompany } = await import("../matriz/seed");
  const { createSale } = await import("@/server/sales");
  const { saveAppointment } = await import("@/server/agenda");
  const { createPurchase } = await import("@/server/purchases");
  const { listMovements, countMovements } = await import("@/server/stock");
  const { listClosedCashRegisters } = await import("@/server/cash");
  const { cashFlow } = await import("@/server/finance");
  const { appointmentInputSchema } = await import("@/lib/agenda");
  const { default: NotasPage } = await import("@/app/(app)/notas/page");
  const { inventoryAction } = await import("@/app/(app)/estoque/actions");
  type Seeded = Awaited<ReturnType<typeof seedCompany>>;

  let a: Seeded, b: Seeded, session: Parameters<typeof createSale>[0];
  const today = new Date().toISOString().slice(0, 10);
  const inDays = (n: number) => new Date(Date.now() + n * 86400_000).toISOString().slice(0, 10);

  beforeAll(async () => {
    a = await seedCompany("A");
    b = await seedCompany("B");
    session = { companyId: a.companyId, userId: a.owner.id, role: "owner", permissions: null, name: "Dona", ver: 1 } as typeof session;
    auth.session = session;
  });
  afterAll(async () => {
    for (const c of [a, b]) if (c) await dropCompany(c.companyId);
  });

  describe("um id alheio no meio de ids próprios é recusado sem gravar nada", () => {
    let before: string[];
    const both = () => Promise.all([snapshot(a.companyId), snapshot(b.companyId)]);
    beforeEach(async () => {
      before = await both();
    });
    async function refuses(fn: () => Promise<unknown>, message: RegExp) {
      const r = await fn().then((value) => ({ value }), (error: Error) => ({ error }));
      expect("error" in r ? r.error.message : "aceitou").toMatch(message);
      expect(await both()).toEqual(before);
    }
    const sale = (o: object) => () =>
      createSale(session, { items: [{ kind: "product", id: a.product.id, quantity: "1", shownPriceCents: 500 }], payments: [{ method: "pix", amountCents: 500 }], ...o });
    const booking = (o: object) => () =>
      saveAppointment(session, null, appointmentInputSchema.parse({ professionalId: a.professional.id, date: inDays(5), time: "15:00", customerId: a.customer.id, customerName: "", serviceIds: [a.service.id], ...o }));
    const purchase = (o: object) => () =>
      createPurchase(session, { supplierId: a.supplier.id, orderDate: today, freight: "0", discount: "0", items: [{ productId: a.ingredient.id, quantity: "2", unitCost: "1,50" }], ...o } as never);

    it("venda: cliente", () => refuses(sale({ customerId: b.customer.id }), /cliente/i));
    it("venda: profissional", () => refuses(sale({ professionalId: b.professional.id }), /profissional/i));
    it("agenda: cliente", () => refuses(booking({ customerId: b.customer.id }), /cliente/i));
    it("agenda: serviço", () => refuses(booking({ serviceIds: [b.service.id] }), /serviço/i));
    it("compra: fornecedor", () => refuses(purchase({ supplierId: b.supplier.id }), /fornecedor/i));
    it("compra: produto", () => refuses(purchase({ items: [{ productId: b.ingredient.id, quantity: "2", unitCost: "1,50" }] }), /produto/i));
  });

  it("inventário misto: conta o próprio, não toca no alheio e avisa que uma linha ficou de fora", async () => {
    const beforeB = await snapshot(b.companyId);
    const form = new FormData();
    form.set(`count_${a.product.id}`, "7");
    form.set(`count_${b.product.id}`, "3");
    const r = await inventoryAction({}, form);
    expect(r).toMatchObject({ ok: true });
    expect(r.message).toMatch(/1 produto\(s\) contado\(s\).*1 produto\(s\) não encontrado\(s\)/);
    const [own] = await db.select({ q: t.products.stockQty }).from(t.products).where(eq(t.products.id, a.product.id));
    expect(Number(own.q)).toBe(7);
    expect(await snapshot(b.companyId)).toBe(beforeB);
  });

  describe("listas sem nome só mostram a própria empresa", () => {
    const page = { limit: 50, offset: 0 };
    it("movimentações de estoque", async () => {
      for (const c of [a, b]) await db.insert(t.stockMovements).values({ companyId: c.companyId, productId: c.product.id, quantity: "-1", reason: "perda", balanceAfter: "9", notes: `Mov ${c.marca}` });
      const rows = JSON.stringify(await listMovements(a.companyId, {}, page));
      expect(rows).toContain(a.marca);
      expect(rows).not.toContain(b.marca);
      expect(await countMovements(a.companyId)).toBe(await db.$count(t.stockMovements, eq(t.stockMovements.companyId, a.companyId)));
    });
    it("caixas fechados", async () => {
      for (const c of [a, b]) await db.insert(t.cashRegisters).values({ companyId: c.companyId, openedBy: c.actor.id, openingCents: 1, status: "closed", closedAt: new Date() });
      expect((await listClosedCashRegisters(a.companyId)).map((r) => r.companyId)).toEqual([a.companyId]);
    });
    it("fluxo de caixa: vendas, contas pagas e contas em aberto", async () => {
      const total = async () => JSON.stringify(await cashFlow(a.companyId, inDays(-3), inDays(3)));
      const before = await total();
      await db.update(t.sales).set({ totalCents: 777700 }).where(eq(t.sales.companyId, b.companyId));
      await db.update(t.financeEntries).set({ amountCents: 888800 }).where(eq(t.financeEntries.companyId, b.companyId));
      await db.insert(t.financeEntries).values({ companyId: b.companyId, type: "receber", description: "paga", amountCents: 999900, dueDate: today, paidDate: today, paidAmountCents: 999900, paymentMethod: "pix" });
      expect(await total()).toBe(before);
      // Controle: o mesmo tipo de lançamento em A muda o resultado.
      await db.update(t.sales).set({ totalCents: 777700 }).where(eq(t.sales.id, a.mySale.id));
      expect(await total()).not.toBe(before);
    });
    it("notas fiscais: lista, pendentes e a conferir", async () => {
      const numbers = { a: 7654321, b: 8765432 };
      for (const [c, n] of [[a, numbers.a], [b, numbers.b]] as const) await db.update(t.fiscalDocuments).set({ number: n }).where(eq(t.fiscalDocuments.id, c.uncertainDoc.id));
      const tree = async () => JSON.stringify(await NotasPage({ searchParams: Promise.resolve({}) }), (k, v) => (k === "type" && typeof v !== "string" ? undefined : v));
      const before = await tree();
      expect(before).toContain(String(numbers.a));
      expect(before).not.toContain(String(numbers.b));
      // Mais notas em B, inclusive em contingência, não mudam nada na tela de A.
      await db.update(t.fiscalDocuments).set({ status: "contingencia", totalCents: 123456 }).where(eq(t.fiscalDocuments.companyId, b.companyId));
      await db.insert(t.fiscalDocuments).values({ companyId: b.companyId, saleId: b.mySale.id, kind: "nfse", environment: "producao", status: "autorizado", series: "1", number: 5, totalCents: 432100 });
      expect(await tree()).toBe(before);
    });
  });
});
