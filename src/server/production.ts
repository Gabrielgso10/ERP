import "server-only";
import { and, asc, desc, eq, inArray, isNotNull, sql } from "drizzle-orm";
import { alias } from "drizzle-orm/pg-core";
import { db, schema } from "@/db";
import type { SessionPayload } from "@/lib/session";
import { fromMilli, lineCents, productionSchema, recipeCost, recipeSchema, scaleRecipe, toMilli } from "@/lib/stock";
import { applyStockMove, lockProducts, StockError } from "./stock";

const p = schema.products;
const ri = schema.recipeItems;
const pr = schema.productions;
/** O insumo também é um produto. */
const ing = alias(schema.products, "ing");

/** Ficha técnica do produto com custo atual de cada insumo. */
export async function getRecipe(companyId: string, productId: string) {
  const rows = await db
    .select({
      id: ri.id,
      ingredientId: ri.ingredientId,
      quantity: ri.quantity,
      name: ing.name,
      unit: ing.unit,
      costCents: ing.costCents,
      stockQty: ing.stockQty,
    })
    .from(ri)
    .innerJoin(ing, eq(ing.id, ri.ingredientId))
    .where(and(eq(ri.companyId, companyId), eq(ri.productId, productId)))
    .orderBy(asc(ri.position));
  return rows.map((r) => ({ ...r, costCents: Number(r.costCents), lineCostCents: lineCents(r.quantity, Number(r.costCents)) }));
}

/** Grava a ficha técnica (substitui a anterior). */
export async function saveRecipe(companyId: string, productId: string, raw: unknown) {
  const parsed = recipeSchema.safeParse(raw);
  if (!parsed.success) throw new StockError(parsed.error.issues[0]?.message ?? "Dados inválidos");
  const { recipeYield, items } = parsed.data;
  if (items.some((i) => i.ingredientId === productId)) throw new StockError("O produto não pode ser insumo dele mesmo.");
  const ids = [...new Set(items.map((i) => i.ingredientId))];
  if (ids.length !== items.length) throw new StockError("Um insumo aparece duas vezes na receita.");
  await db.transaction(async (tx) => {
    const found = await tx
      .select({ id: p.id })
      .from(p)
      .where(and(eq(p.companyId, companyId), inArray(p.id, [productId, ...ids])));
    if (found.length !== ids.length + 1) throw new StockError("Produto ou insumo não encontrado.");
    await tx.update(p).set({ recipeYield }).where(and(eq(p.companyId, companyId), eq(p.id, productId)));
    await tx.delete(ri).where(and(eq(ri.companyId, companyId), eq(ri.productId, productId)));
    await tx.insert(ri).values(items.map((i, position) => ({ companyId, productId, ingredientId: i.ingredientId, quantity: i.quantity, position })));
  });
}

export async function deleteRecipe(companyId: string, productId: string) {
  await db.transaction(async (tx) => {
    await tx.delete(ri).where(and(eq(ri.companyId, companyId), eq(ri.productId, productId)));
    await tx.update(p).set({ recipeYield: null }).where(and(eq(p.companyId, companyId), eq(p.id, productId)));
  });
}

/** Produtos com ficha técnica, com custo pela receita e margem sobre o preço. */
export async function listRecipes(companyId: string) {
  const products = await db
    .select({ id: p.id, name: p.name, unit: p.unit, priceCents: p.priceCents, costCents: p.costCents, recipeYield: p.recipeYield, stockQty: p.stockQty })
    .from(p)
    .where(and(eq(p.companyId, companyId), eq(p.active, true), isNotNull(p.recipeYield)))
    .orderBy(asc(p.name));
  if (!products.length) return [];
  const items = await db
    .select({ productId: ri.productId, quantity: ri.quantity, costCents: ing.costCents })
    .from(ri)
    .innerJoin(ing, eq(ing.id, ri.ingredientId))
    .where(and(eq(ri.companyId, companyId), inArray(ri.productId, products.map((x) => x.id))));
  return products.map((prod) => {
    const lines = items.filter((i) => i.productId === prod.id).map((i) => ({ quantity: i.quantity, costCents: Number(i.costCents) }));
    return { ...prod, ingredients: lines.length, ...recipeCost(lines, prod.recipeYield) };
  });
}

/**
 * Registra uma produção: baixa os insumos (receita × quantidade de receitas) e dá entrada
 * no produto pronto com o custo apurado, que entra no custo médio do produto.
 * Insumo pode ficar negativo (como nas vendas): a tela avisa antes.
 */
export async function produce(session: SessionPayload, raw: Record<string, string>) {
  const parsed = productionSchema.safeParse(raw);
  if (!parsed.success) throw new StockError(parsed.error.issues[0]?.message ?? "Dados inválidos");
  const input = parsed.data;
  const companyId = session.companyId;

  return db.transaction(async (tx) => {
    await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${"productions:" + companyId}))`);
    const [product] = await tx
      .select({ id: p.id, name: p.name, recipeYield: p.recipeYield })
      .from(p)
      .where(and(eq(p.companyId, companyId), eq(p.id, input.productId)));
    if (!product) throw new StockError("Produto não encontrado.");
    if (!product.recipeYield) throw new StockError("Cadastre a ficha técnica deste produto antes de produzir.");
    const recipe = await tx
      .select({ ingredientId: ri.ingredientId, quantity: ri.quantity })
      .from(ri)
      .where(and(eq(ri.companyId, companyId), eq(ri.productId, product.id)))
      .orderBy(asc(ri.position));
    if (!recipe.length) throw new StockError("A ficha técnica está sem insumos.");

    const produced = input.quantity ?? fromMilli(Math.round((toMilli(product.recipeYield) * toMilli(input.batches)) / 1000));
    if (toMilli(produced) <= 0) throw new StockError("Quantidade produzida inválida.");

    const [{ next }] = await tx
      .select({ next: sql<number>`coalesce(max(${pr.number}), 0)::int + 1` })
      .from(pr)
      .where(eq(pr.companyId, companyId));
    const [row] = await tx
      .insert(pr)
      .values({
        companyId,
        number: next,
        productId: product.id,
        batches: input.batches,
        quantity: produced,
        totalCostCents: 0,
        unitCostCents: 0,
        notes: input.notes,
        userId: session.userId,
      })
      .returning({ id: pr.id, number: pr.number });

    let total = 0;
    const scaled = scaleRecipe(recipe, input.batches);
    // Insumos e produto pronto travados juntos, em ordem de id (mesma regra de vendas e compras).
    await lockProducts(tx, companyId, [product.id, ...scaled.map((line) => line.ingredientId)]);
    for (const line of scaled) {
      if (toMilli(line.consumed) === 0) continue;
      const res = await applyStockMove(tx, {
        companyId,
        productId: line.ingredientId,
        quantity: `-${line.consumed}`,
        reason: "producao",
        productionId: row.id,
        userId: session.userId,
        notes: `Produção nº ${row.number}: ${product.name}`,
      });
      total += lineCents(line.consumed, res.costCents);
    }
    const unit = Math.round((total * 1000) / toMilli(produced));
    await applyStockMove(tx, {
      companyId,
      productId: product.id,
      quantity: produced,
      reason: "producao",
      productionId: row.id,
      userId: session.userId,
      entryCostCents: unit,
      notes: `Produção nº ${row.number}`,
    });
    await tx.update(pr).set({ totalCostCents: total, unitCostCents: unit }).where(eq(pr.id, row.id));
    return { id: row.id, number: row.number, quantity: produced, totalCostCents: total, unitCostCents: unit };
  });
}

/** Estorna uma produção: devolve os insumos e tira o produto pronto do estoque. */
export async function cancelProduction(session: SessionPayload, id: string) {
  const companyId = session.companyId;
  await db.transaction(async (tx) => {
    const [row] = await tx
      .select({ id: pr.id, number: pr.number, canceledAt: pr.canceledAt })
      .from(pr)
      .where(and(eq(pr.companyId, companyId), eq(pr.id, id)))
      .for("update");
    if (!row) throw new StockError("Produção não encontrada.");
    if (row.canceledAt) throw new StockError("Esta produção já foi estornada.");
    const m = schema.stockMovements;
    const moves = await tx
      .select({ productId: m.productId, quantity: m.quantity })
      .from(m)
      .where(and(eq(m.companyId, companyId), eq(m.productionId, id), eq(m.reason, "producao")));
    await lockProducts(tx, companyId, moves.map((mv) => mv.productId));
    for (const mv of moves) {
      await applyStockMove(tx, {
        companyId,
        productId: mv.productId,
        quantity: (-Number(mv.quantity)).toFixed(3),
        reason: "cancelamento_producao",
        productionId: id,
        userId: session.userId,
        notes: `Estorno da produção nº ${row.number}`,
      });
    }
    await tx.update(pr).set({ canceledAt: new Date(), canceledBy: session.userId }).where(eq(pr.id, id));
  });
}

export async function listProductions(companyId: string, limit = 100) {
  return db
    .select({
      id: pr.id,
      number: pr.number,
      createdAt: pr.createdAt,
      batches: pr.batches,
      quantity: pr.quantity,
      totalCostCents: pr.totalCostCents,
      unitCostCents: pr.unitCostCents,
      canceledAt: pr.canceledAt,
      notes: pr.notes,
      productId: pr.productId,
      productName: p.name,
      unit: p.unit,
      priceCents: p.priceCents,
      userName: schema.users.name,
    })
    .from(pr)
    .innerJoin(p, eq(p.id, pr.productId))
    .leftJoin(schema.users, eq(schema.users.id, pr.userId))
    .where(eq(pr.companyId, companyId))
    .orderBy(desc(pr.number))
    .limit(limit);
}
