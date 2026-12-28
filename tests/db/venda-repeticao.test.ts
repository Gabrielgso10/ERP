/**
 * Venda repetida pela rede: a resposta de "finalizar" se perde depois de a venda ser gravada e o PDV tenta
 * de novo. Com a mesma chave de repetição, a segunda tentativa devolve a venda gravada e não lança nada
 * (venda, itens, pagamentos, estoque) de novo.
 */
import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

const auth = vi.hoisted(() => ({ session: null as unknown }));
const emits = vi.hoisted(() => ({ calls: 0 }));
vi.mock("server-only", () => ({}));
vi.mock("next/cache", () => ({ revalidatePath: () => {} }));
vi.mock("@/server/auth", async (original) => ({ ...(await original<typeof import("@/server/auth")>()), requireSession: async () => auth.session }));
// A emissão automática é contada, não executada: a repetição não pode chamá-la de novo.
vi.mock("@/server/fiscal/emit", async (original) => ({
  ...(await original<typeof import("@/server/fiscal/emit")>()),
  autoEmitForSale: async () => {
    emits.calls++;
    await new Promise((r) => setTimeout(r, 20));
    return [{ kind: "nfce", ok: true, message: "simulada" }];
  },
}));

describe.skipIf(!process.env.DATABASE_URL)("venda com chave de repetição", async () => {
  const { db, schema: t } = await import("@/db");
  const { eq } = await import("drizzle-orm");
  const { createSale, cancelSale, SaleError } = await import("@/server/sales");
  const { finalizeSale, resolveSaleRequestAction: resolve } = await import("@/app/(app)/pdv/actions");
  const companyId = randomUUID(), product = randomUUID(), seller = randomUUID(), other = randomUUID();
  const session = (userId: string) => ({ companyId, userId, role: "staff" as const, permissions: ["vender"], name: "Caixa", ver: 1 });
  const sale = (requestId?: string | null) => ({
    items: [{ kind: "product" as const, id: product, quantity: "1", shownPriceCents: 1690 }],
    payments: [{ method: "dinheiro" as const, amountCents: 2000 }],
    requestId,
  });
  const state = async () => ({
    sales: await db.$count(t.sales, eq(t.sales.companyId, companyId)),
    items: await db.$count(t.saleItems, eq(t.saleItems.companyId, companyId)),
    payments: await db.$count(t.salePayments, eq(t.salePayments.companyId, companyId)),
    moves: await db.$count(t.stockMovements, eq(t.stockMovements.companyId, companyId)),
    stock: (await db.select({ q: t.products.stockQty }).from(t.products).where(eq(t.products.id, product)))[0].q,
  });

  beforeAll(async () => {
    await db.insert(t.companies).values({ id: companyId, name: "Repetição" });
    await db.insert(t.users).values([
      { id: seller, companyId, name: "Caixa", email: `caixa-${seller}@exemplo.test`, passwordHash: "x", role: "staff", permissions: ["vender"] },
      { id: other, companyId, name: "Outro", email: `outro-${other}@exemplo.test`, passwordHash: "x", role: "staff", permissions: ["vender"] },
    ]);
    await db.insert(t.cashRegisters).values({ companyId });
    await db.insert(t.products).values({ companyId, id: product, name: "Pão", priceCents: 1690, stockQty: "100" });
  });
  afterAll(async () => {
    for (const table of [t.stockMovements, t.sales, t.cashRegisters, t.users]) await db.delete(table).where(eq(table.companyId, companyId));
    await db.delete(t.companies).where(eq(t.companies.id, companyId));
  });

  it("a mesma chave duas vezes grava uma venda só e baixa o estoque uma vez", async () => {
    const key = randomUUID();
    const before = await state();
    const first = await createSale(session(seller), sale(key));
    const after = await state();
    const again = await createSale(session(seller), sale(key));
    expect(first.replayed).toBe(false);
    expect(again).toMatchObject({ id: first.id, number: first.number, totalCents: 1690, changeCents: 310, replayed: true });
    expect(await state()).toEqual(after);
    expect(after.sales - before.sales).toBe(1);
    expect(Number(before.stock) - Number(after.stock)).toBe(1);
  });

  it("duas tentativas ao mesmo tempo com a mesma chave também gravam uma só", async () => {
    const key = randomUUID();
    const before = await state();
    const results = await Promise.all([1, 2, 3].map(() => createSale(session(seller), sale(key))));
    expect(new Set(results.map((r) => r.id)).size).toBe(1);
    expect(results.filter((r) => !r.replayed)).toHaveLength(1);
    const after = await state();
    expect(after.sales - before.sales).toBe(1);
    expect(after.moves - before.moves).toBe(1);
  });

  it("chaves diferentes (ou sem chave) são vendas diferentes", async () => {
    const before = await state();
    await createSale(session(seller), sale(randomUUID()));
    await createSale(session(seller), sale(randomUUID()));
    await createSale(session(seller), sale(null));
    await createSale(session(seller), sale(undefined));
    expect((await state()).sales - before.sales).toBe(4);
  });

  it("a chave de outra pessoa não devolve a venda dela", async () => {
    const key = randomUUID();
    await createSale(session(seller), sale(key));
    const before = await state();
    await expect(createSale(session(other), sale(key))).rejects.toBeInstanceOf(SaleError);
    expect(await state()).toEqual(before);
  });

  it("caixa fechado depois de gravar: repetir ainda devolve a venda, sem pedir para abrir o caixa", async () => {
    const key = randomUUID();
    const first = await createSale(session(seller), sale(key));
    await db.update(t.cashRegisters).set({ status: "closed", closedAt: new Date() }).where(eq(t.cashRegisters.companyId, companyId));
    try {
      await expect(createSale(session(seller), sale(key))).resolves.toMatchObject({ id: first.id, replayed: true });
      await expect(createSale(session(seller), sale(randomUUID()))).rejects.toThrow(/Abra o caixa/);
    } finally {
      await db.insert(t.cashRegisters).values({ companyId });
    }
  });

  it("a mesma chave com outro conteúdo (observação, preço visto) é recusada e não devolve a venda", async () => {
    const key = randomUUID();
    const first = await createSale(session(seller), sale(key));
    const before = await state();
    for (const changed of [{ ...sale(key), notes: "mudou a observação" }, { ...sale(key), items: [{ ...sale(key).items[0], shownPriceCents: 1500 }] }]) {
      await expect(createSale(session(seller), changed)).rejects.toThrow(new RegExp(`venda nº ${first.number} com outro conteúdo`));
    }
    expect(await state()).toEqual(before);
  });

  it("venda cancelada depois de gravada: a repetição não devolve sucesso", async () => {
    const key = randomUUID();
    auth.session = session(seller);
    const first = await finalizeSale(sale(key));
    expect(first.ok).toBe(true);
    await cancelSale({ ...session(seller), permissions: ["vender", "cancelar_vendas", "faturamento"] }, (first as { id: string }).id, "teste de repetição");
    const before = await state();
    const again = await finalizeSale(sale(key));
    expect(again).toMatchObject({ ok: false, settled: true });
    expect((again as { message: string }).message).toMatch(/cancelada/);
    expect(await state()).toEqual(before);
    expect(await resolve(key)).toMatchObject({ state: "registrada", canceled: true });
  });

  it("finalizar: duas chamadas simultâneas com a mesma chave emitem a nota uma vez só, e a repetição não emite", async () => {
    const key = randomUUID();
    auth.session = session(seller);
    emits.calls = 0;
    const [r1, r2] = await Promise.all([finalizeSale(sale(key)), finalizeSale(sale(key))]);
    expect(r1.ok && r2.ok).toBe(true);
    expect((r1 as { id: string }).id).toBe((r2 as { id: string }).id);
    expect([r1, r2].filter((r) => (r as { replayed: boolean }).replayed)).toHaveLength(1);
    expect(emits.calls).toBe(1);
    const again = await finalizeSale(sale(key));
    expect(again).toMatchObject({ ok: true, replayed: true });
    expect(emits.calls).toBe(1);
  });

  it("conferir a tentativa: acha a própria; a de outra pessoa não aparece nem é descartada", async () => {
    const key = randomUUID();
    const first = await createSale(session(seller), sale(key));
    auth.session = session(other);
    expect(await resolve(key)).toEqual({ state: "alheia" });
    auth.session = session(seller);
    expect(await resolve(key)).toMatchObject({ state: "registrada", id: first.id, canceled: false });
  });

  it("conferir antes de o pedido chegar: a chave é descartada e o pedido atrasado não grava nada", async () => {
    const key = randomUUID();
    auth.session = session(seller);
    const before = await state();
    expect(await resolve(key)).toEqual({ state: "descartada" });
    const late = await finalizeSale(sale(key));
    expect(late).toMatchObject({ ok: false, settled: true });
    expect((late as { message: string }).message).toMatch(/descartada/);
    // Repetir de novo continua recusado, e conferir de novo continua dizendo descartada.
    expect(await finalizeSale(sale(key))).toMatchObject({ ok: false, settled: true });
    expect(await resolve(key)).toEqual({ state: "descartada" });
    expect(await state()).toEqual(before);
  });

  it("conferir ao mesmo tempo que o pedido chega: o desfecho sempre bate com o que foi gravado", async () => {
    auth.session = session(seller);
    for (let i = 0; i < 6; i++) {
      const key = randomUUID();
      const before = await state();
      const [checked, sent] = i % 2 ? await Promise.all([resolve(key), finalizeSale(sale(key))]) : (await Promise.all([finalizeSale(sale(key)), resolve(key)])).reverse() as [Awaited<ReturnType<typeof resolve>>, Awaited<ReturnType<typeof finalizeSale>>];
      const after = await state();
      if (checked.state === "registrada") {
        expect(sent).toMatchObject({ ok: true, id: checked.id });
        expect(after.sales).toBe(before.sales + 1);
      } else {
        expect(checked).toEqual({ state: "descartada" });
        expect(sent).toMatchObject({ ok: false, settled: true });
        expect(after).toEqual(before);
      }
      // Depois do desfecho, nada mais muda com a mesma chave.
      await finalizeSale(sale(key));
      expect(await state()).toEqual(after);
    }
  });

  it("duas compras iguais de propósito, cada uma com a sua chave, gravam duas vendas", async () => {
    auth.session = session(seller);
    const before = await state();
    const a = await finalizeSale(sale(randomUUID()));
    const b = await finalizeSale(sale(randomUUID()));
    expect(a.ok && b.ok).toBe(true);
    expect((a as { id: string }).id).not.toBe((b as { id: string }).id);
    expect((await state()).sales).toBe(before.sales + 2);
  });

  it("sem permissão de vender, conferir não descarta nada", async () => {
    const key = randomUUID();
    auth.session = { ...session(seller), permissions: [] };
    expect(await resolve(key)).toMatchObject({ state: "negado" });
    auth.session = session(seller);
    expect(await finalizeSale(sale(key))).toMatchObject({ ok: true });
  });

  it("chave que não é UUID é recusada antes de gravar", async () => {
    const before = await state();
    await expect(createSale(session(seller), sale("nao-e-uuid"))).rejects.toBeInstanceOf(SaleError);
    expect(await state()).toEqual(before);
  });
});
