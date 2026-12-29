/** Crediário: venda parcelada fora do cartão, recebimento, caixa, cancelamento e valores sem contar em dobro. */
import { randomUUID } from "node:crypto";
import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";

const auth = vi.hoisted(() => ({ session: null as unknown }));
vi.mock("server-only", () => ({}));
vi.mock("next/cache", () => ({ revalidatePath: () => {} }));
vi.mock("next/navigation", () => ({
  redirect: (to: string) => {
    throw new Error(`REDIRECT ${to}`);
  },
}));
vi.mock("@/server/auth", async (original) => ({ ...(await original<typeof import("@/server/auth")>()), requireSession: async () => auth.session }));

describe.skipIf(!process.env.DATABASE_URL)("crediário", async () => {
  const { db, schema: t } = await import("@/db");
  const { and, asc, eq } = await import("drizzle-orm");
  const { createSale, cancelSale, getSale } = await import("@/server/sales");
  const { creditSummary, listInstallments, receiveInstallment, undoReceipt } = await import("@/server/credit");
  const { getCashSummary, registerCashMovement } = await import("@/server/cash");
  const { cashFlow } = await import("@/server/finance");
  const { revenueByPayment, revenueSummary } = await import("@/server/reports");
  const { loadAccountantMonth } = await import("@/server/accountant");
  const { resolveMonth } = await import("@/lib/accountant");
  const { deleteCustomer } = await import("@/app/(app)/clientes/actions");
  const finance = await import("@/app/(app)/financeiro/actions");
  const { addMonths } = await import("@/lib/finance");
  const { todayISO } = await import("@/lib/format");
  type Session = Parameters<typeof cancelSale>[0];

  const today = todayISO();
  const first = addMonths(today, 1);
  const companies: string[] = [];
  let companyId: string, cashId: string, customerId: string, productId: string, owner: Session;

  beforeEach(async () => {
    companyId = randomUUID();
    companies.push(companyId);
    await db.insert(t.companies).values({ id: companyId, name: "Loja Crediário" });
    owner = await person("owner", null);
    auth.session = owner;
    cashId = (await db.insert(t.cashRegisters).values({ companyId, openingCents: 10000 }).returning())[0].id;
    customerId = (await db.insert(t.customers).values({ companyId, name: "Ana" }).returning())[0].id;
    productId = (await db.insert(t.products).values({ companyId, name: "Perfume", priceCents: 10000, stockQty: "10" }).returning())[0].id;
  });
  afterAll(async () => {
    for (const id of companies) {
      await db.delete(t.sales).where(eq(t.sales.companyId, id));
      await db.delete(t.companies).where(eq(t.companies.id, id));
    }
  });

  async function person(role: "owner" | "staff", permissions: string[] | null) {
    const [u] = await db.insert(t.users).values({ companyId, name: "Pessoa", email: `${randomUUID()}@exemplo.test`, passwordHash: "x", role, permissions }).returning();
    return { companyId, userId: u.id, role, permissions, name: u.name, ver: 0 } as unknown as Session;
  }
  /** Venda de R$ 100: entrada em dinheiro e o resto no crediário. */
  const sell = (over: object = {}, options = { allowCredit: true }) =>
    createSale(
      owner,
      {
        items: [{ kind: "product", id: productId, quantity: "1", shownPriceCents: 10000 }],
        customerId,
        payments: [{ method: "dinheiro", amountCents: 1000 }, { method: "crediario", amountCents: 9000 }],
        credit: { count: 3, firstDueDate: first },
        ...over,
      },
      options,
    );
  const entries = () => db.select().from(t.financeEntries).where(eq(t.financeEntries.companyId, companyId)).orderBy(asc(t.financeEntries.dueDate), asc(t.financeEntries.amountCents));
  /** Tela atualizada: manda a versão que a parcela tem agora. */
  const current = async (id: string) => (await db.select({ r: t.financeEntries.revision }).from(t.financeEntries).where(eq(t.financeEntries.id, id)))[0].r;
  const receive = async (id: string, amountCents: number, over: Partial<Parameters<typeof receiveInstallment>[1]> = {}, who = owner) =>
    receiveInstallment(who, { id, revision: await current(id), amountCents, method: "dinheiro", rest: "aberto", ...over });
  const undo = async (id: string, who = owner) => undoReceipt(who, { id, revision: await current(id) });
  const expected = async () => (await getCashSummary(companyId, cashId)).expectedCashCents;

  it("grava as parcelas no nome do cliente e só a entrada vai para a gaveta", async () => {
    const sale = await sell();
    const rows = await entries();
    expect(rows.map((r) => [r.installment, r.dueDate, r.amountCents, r.customerId, r.saleId])).toEqual(
      [0, 1, 2].map((i) => [i + 1, addMonths(first, i), 3000, customerId, sale.id]),
    );
    expect(await expected()).toBe(11000);
    expect(await creditSummary(companyId, customerId)).toMatchObject({ openCents: 9000, overdueCents: 0 });
  });

  it("faturamento conta a venda inteira uma vez; fluxo de caixa só o que entrou", async () => {
    await sell();
    const sum = async () => {
      const rows = await cashFlow(companyId, today, addMonths(first, 3));
      const add = (k: "salesCents" | "receivedCents" | "toReceiveCents") => rows.reduce((a, r) => a + r[k], 0);
      return { sales: add("salesCents"), received: add("receivedCents"), toReceive: add("toReceiveCents"), projected: rows.at(-1)!.projectedBalanceCents };
    };
    expect(await sum()).toEqual({ sales: 1000, received: 0, toReceive: 9000, projected: 10000 });
    await receive((await entries())[0].id, 3000);
    expect(await sum()).toEqual({ sales: 1000, received: 3000, toReceive: 6000, projected: 10000 });
    expect(await revenueSummary(companyId, today, today)).toMatchObject({ count: 1, totalCents: 10000 });
    const byPayment = await revenueByPayment(companyId, today, today);
    expect(Object.fromEntries(byPayment.map((r) => [r.method, r.totalCents]))).toEqual({ dinheiro: 1000, crediario: 9000 });
  });

  it("arquivo do contador: a venda conta uma vez e a parcela recebida sai em quadro separado", async () => {
    await sell();
    const [p1, p2] = await entries();
    await receive(p1.id, 3000);
    await receive(p2.id, 0, { rest: "desconto" });
    const data = await loadAccountantMonth(companyId, resolveMonth(today.slice(0, 7))!, { receivables: true });
    expect(data.totals).toMatchObject({ count: 1, totalCents: 10000 });
    expect(Object.fromEntries(data.payments.map((r) => [r.method, r.totalCents]))).toEqual({ dinheiro: 1000, crediario: 9000 });
    expect(data.receivables).toEqual([{ category: "Crediário", totalCents: 3000 }]);
  });

  it("recusa sem cliente, sem acesso, sem parcelas, com data passada e cliente de outra empresa, sem gravar nada", async () => {
    await expect(sell({ customerId: null })).rejects.toThrow(/Escolha o cliente/);
    await expect(sell({}, { allowCredit: false })).rejects.toThrow(/não permite vender no crediário/);
    await expect(sell({ credit: null })).rejects.toThrow(/parcelas/);
    await expect(sell({ credit: { count: 2, firstDueDate: "2020-01-01" } })).rejects.toThrow(/já passou/);
    await expect(sell({ customerId: randomUUID() })).rejects.toThrow(/Cliente não encontrado/);
    expect(await db.$count(t.sales, eq(t.sales.companyId, companyId))).toBe(0);
    expect(await entries()).toEqual([]);
  });

  it("repetir a mesma tentativa não duplica parcelas, mesmo se o acesso mudou no meio", async () => {
    const requestId = randomUUID();
    const a = await sell({ requestId });
    const b = await sell({ requestId }, { allowCredit: false });
    expect(b).toMatchObject({ id: a.id, replayed: true });
    expect(await entries()).toHaveLength(3);
    await expect(sell({ requestId, credit: { count: 2, firstDueDate: first } })).rejects.toThrow(/outro conteúdo/);
  });

  it("dinheiro da parcela entra na gaveta e exige caixa aberto; Pix não", async () => {
    await sell();
    const [p1, p2, p3] = await entries();
    expect(await receive(p1.id, 3000)).toMatchObject({ ok: true });
    expect(await expected()).toBe(14000);
    expect(await receive(p2.id, 3000, { method: "pix" })).toMatchObject({ ok: true });
    const summary = await getCashSummary(companyId, cashId);
    expect(summary).toMatchObject({ expectedCashCents: 14000, salesTotalCents: 10000, installmentsByMethod: { dinheiro: 3000, pix: 3000 } });
    await db.update(t.cashRegisters).set({ status: "closed" }).where(eq(t.cashRegisters.id, cashId));
    expect(await receive(p3.id, 3000)).toMatchObject({ ok: false, message: expect.stringMatching(/Abra o caixa/) });
    expect(await receive(p3.id, 3000, { method: "pix" })).toMatchObject({ ok: true });
  });

  it("dois cliques ao mesmo tempo recebem uma vez só", async () => {
    await sell();
    const [p] = await entries();
    const r = await Promise.all([receive(p.id, 3000), receive(p.id, 3000)]);
    expect(r.filter((x) => x.ok)).toHaveLength(1);
    expect(await expected()).toBe(14000);
  });

  it("parcial deixa o restante em aberto e desfazer junta de novo", async () => {
    const sale = await sell();
    const [p] = await entries();
    await receive(p.id, 1000);
    expect(await creditSummary(companyId, customerId)).toMatchObject({ openCents: 8000 });
    const plan = (await getSale(companyId, sale.id))!.installments;
    expect(plan.map((i) => [i.installment, i.amountCents, i.openCents])).toEqual([[1, 3000, 2000], [2, 3000, 3000], [3, 3000, 3000]]);
    expect(await undo(p.id)).toMatchObject({ ok: true });
    expect((await entries()).map((r) => [r.amountCents, r.paidDate])).toEqual([[3000, null], [3000, null], [3000, null]]);
    expect(await expected()).toBe(11000);
  });

  it.each([["mesmo valor", 3000], ["valor diferente", 2000]])("tela antiga não desfaz o recebimento feito depois: %s", async (_name, again) => {
    await sell();
    const [p] = await entries();
    await receive(p.id, 3000);
    const seen = { id: p.id, revision: await current(p.id) };
    expect(await undoReceipt(owner, seen)).toMatchObject({ ok: true });
    // A resposta atrasada do mesmo estorno não faz nada; receber de novo de propósito continua valendo.
    expect(await undoReceipt(owner, seen)).toMatchObject({ ok: false, message: expect.stringMatching(/já foi desfeito/) });
    expect(await receive(p.id, again)).toMatchObject({ ok: true });

    const before = [await entries(), await expected(), await creditSummary(companyId, customerId)];
    expect(await undoReceipt(owner, seen)).toMatchObject({ ok: false, message: expect.stringMatching(/mudou depois/) });
    expect([await entries(), await expected(), await creditSummary(companyId, customerId)]).toEqual(before);
    expect(await undo(p.id)).toMatchObject({ ok: true });
    expect(await expected()).toBe(11000);
  });

  it("tela antiga não recebe parcela que já foi recebida e reaberta", async () => {
    await sell();
    const [p] = await entries();
    await receive(p.id, 3000);
    await undo(p.id);
    const before = await entries();
    expect(await receive(p.id, 3000, { revision: 0 })).toMatchObject({ ok: false, message: expect.stringMatching(/mudou depois/) });
    expect(await entries()).toEqual(before);
    expect(await expected()).toBe(11000);
    expect(await receive(p.id, 3000)).toMatchObject({ ok: true });
  });

  it("estorno antigo e novo recebimento ao mesmo tempo: o novo nunca se perde", async () => {
    await sell();
    const [p] = await entries();
    await receive(p.id, 3000);
    const seen = { id: p.id, revision: await current(p.id) };
    await undo(p.id);
    const [paid, old] = await Promise.all([receive(p.id, 2500, { rest: "desconto" }), undoReceipt(owner, seen)]);
    expect([paid.ok, old.ok]).toEqual([true, false]);
    expect(await expected()).toBe(13500);
  });

  it("parcial sobre parcial: desfazer o primeiro mantém o segundo recebido e o total da parcela", async () => {
    const sale = await sell();
    const [p] = await entries();
    await receive(p.id, 1000);
    const rest = (await entries()).find((r) => r.installment === 1 && !r.paidDate)!;
    await receive(rest.id, 500);
    expect(await expected()).toBe(12500);

    expect(await undo(p.id)).toMatchObject({ ok: true });
    const first = async () => (await entries()).filter((r) => r.installment === 1).map((r) => [r.id, r.amountCents, r.paidAmountCents]);
    expect(await first()).toEqual([[rest.id, 500, 500], [p.id, 2500, null]]);
    expect(await expected()).toBe(11500);
    expect(await creditSummary(companyId, customerId)).toMatchObject({ openCents: 8500 });

    expect(await undo(rest.id)).toMatchObject({ ok: true });
    expect(await first()).toEqual([[rest.id, 3000, null]]);
    expect(await expected()).toBe(11000);
    await cancelSale(owner, sale.id, "desistiu");
    expect(await entries()).toEqual([]);
  });

  it("recebido sem caixa aberto: quem recebeu desfaz no mesmo dia; depois, só quem confere o caixa", async () => {
    await sell();
    const [p] = await entries();
    await db.update(t.cashRegisters).set({ status: "closed" }).where(eq(t.cashRegisters.id, cashId));
    const seller = await person("staff", ["vender", "crediario"]);
    expect(await receive(p.id, 3000, { method: "pix" }, seller)).toMatchObject({ ok: true });
    expect(await undo(p.id, seller)).toMatchObject({ ok: true });
    await receive(p.id, 3000, { method: "pix" }, seller);
    await db.update(t.financeEntries).set({ paidDate: "2026-01-10" }).where(eq(t.financeEntries.id, p.id));
    expect(await undo(p.id, seller)).toMatchObject({ ok: false, message: expect.stringMatching(/outro dia/) });
    expect(await undo(p.id)).toMatchObject({ ok: true });
  });

  it("juros, desconto e encerrar sem receber", async () => {
    await sell();
    const [p1, p2, p3] = await entries();
    await receive(p1.id, 3300);
    await receive(p2.id, 2500, { rest: "desconto" });
    expect(await expected()).toBe(11000 + 3300 + 2500);
    const seller = await person("staff", ["vender", "crediario"]);
    expect(await receive(p3.id, 0, { rest: "desconto" }, seller)).toMatchObject({ ok: false });
    expect(await receive(p3.id, 0)).toMatchObject({ ok: false });
    expect(await receive(p3.id, 0, { rest: "desconto" })).toMatchObject({ ok: true });
    expect(await creditSummary(companyId, customerId)).toMatchObject({ openCents: 0 });
    expect(await expected()).toBe(16800);
  });

  it("desfazer: só quem recebeu, com dinheiro na gaveta e antes de fechar o caixa", async () => {
    await sell();
    const [p] = await entries();
    const seller = await person("staff", ["vender", "crediario"]);
    await receive(p.id, 3000);
    expect(await undo(p.id, seller)).toMatchObject({ ok: false, message: expect.stringMatching(/Só quem recebeu/) });
    await registerCashMovement({ companyId, userId: null, type: "sangria", amountCents: 12000, notes: null });
    expect(await undo(p.id)).toMatchObject({ ok: false, message: expect.stringMatching(/gaveta/) });
    await db.update(t.cashRegisters).set({ status: "closed" }).where(eq(t.cashRegisters.id, cashId));
    expect(await undo(p.id)).toMatchObject({ ok: false, message: expect.stringMatching(/fechado/) });
  });

  it("cancelar a venda apaga as parcelas; com parcela recebida, recusa", async () => {
    const a = await sell();
    await cancelSale(owner, a.id, "desistiu");
    expect(await entries()).toEqual([]);
    const b = await sell();
    const [p] = await entries();
    await receive(p.id, 3000);
    await expect(cancelSale(owner, b.id, "desistiu")).rejects.toThrow(/parcela do crediário recebida/);
    expect(await entries()).toHaveLength(3);
    await undo(p.id);
    await cancelSale(owner, b.id, "desistiu");
    expect(await entries()).toEqual([]);
  });

  it("receber e cancelar ao mesmo tempo nunca deixa parcela recebida de venda cancelada", async () => {
    const sale = await sell();
    const [p] = await entries();
    await Promise.allSettled([receive(p.id, 3000), cancelSale(owner, sale.id, "desistiu")]);
    const [s] = await db.select({ status: t.sales.status }).from(t.sales).where(eq(t.sales.id, sale.id));
    expect((await entries()).length).toBe(s.status === "canceled" ? 0 : 3);
  });

  it("o financeiro não altera parcela do crediário por fora", async () => {
    await sell();
    const [p] = await entries();
    const form = (o: Record<string, string>) => Object.entries(o).reduce((f, [k, v]) => (f.set(k, v), f), new FormData());
    expect((await finance.settleEntry(p.id, {}, form({ paidDate: today, paidAmount: "30,00" }))).message).toMatch(/crediário/);
    expect((await finance.saveEntry(p.id, {}, form({ type: "receber", description: "outra", amount: "1,00", dueDate: today }))).message).toMatch(/crediário/);
    await expect(finance.deleteEntry(p.id, "seguintes")).rejects.toThrow(/REDIRECT/);
    await receive(p.id, 3000);
    await finance.reopenEntry(p.id);
    const rows = await entries();
    expect(rows).toHaveLength(3);
    expect(rows.find((r) => r.id === p.id)).toMatchObject({ amountCents: 3000, paidAmountCents: 3000 });
  });

  it("cliente devendo não é excluído; quitado, é", async () => {
    await sell({ credit: { count: 1, firstDueDate: today } });
    await expect(deleteCustomer(customerId)).rejects.toThrow(/erro=crediario/);
    await receive((await entries())[0].id, 9000);
    await expect(deleteCustomer(customerId)).rejects.toThrow("REDIRECT /clientes");
    expect(await db.$count(t.customers, eq(t.customers.companyId, companyId))).toBe(0);
  });

  it("atraso, busca por cliente ou número da venda e empresas separadas", async () => {
    const sale = await sell();
    const [p] = await entries();
    await db.update(t.financeEntries).set({ dueDate: "2026-01-10" }).where(and(eq(t.financeEntries.id, p.id)));
    const page = { limit: 50, offset: 0 };
    expect(await creditSummary(companyId)).toMatchObject({ overdueCents: 3000, overdueCustomers: 1 });
    expect((await listInstallments(companyId, { situation: "atrasadas" }, page)).map((r) => r.entry.id)).toEqual([p.id]);
    expect(await listInstallments(companyId, { situation: "abertas", q: String(sale.number) }, page)).toHaveLength(3);
    expect(await listInstallments(companyId, { situation: "abertas", q: "an" }, page)).toHaveLength(3);
    expect(await listInstallments(randomUUID(), { situation: "abertas" }, page)).toEqual([]);
    expect(await receiveInstallment({ ...owner, companyId: randomUUID() } as never, { id: p.id, revision: 0, amountCents: 3000, method: "pix", rest: "aberto" })).toMatchObject({ ok: false });
  });
});
