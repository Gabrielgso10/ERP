import "server-only";
import { and, asc, count, eq, sql } from "drizzle-orm";
import { db, schema } from "@/db";
import type { CategoryKind } from "@/db/schema";
import { SAMPLE_HOURS, SEGMENT_PROFILES, type ModuleKey, type Segment } from "@/lib/segments";

type Tx = Parameters<Parameters<typeof db.transaction>[0]>[0];
const cat = schema.categories;

const KINDS: CategoryKind[] = ["produto", "servico", "pagar", "receber"];

/** Cria as categorias do segmento que a empresa ainda não tem (não apaga nem duplica nada). */
export async function seedCategories(tx: Tx, companyId: string, segment: Segment) {
  const profile = SEGMENT_PROFILES[segment];
  const rows = KINDS.flatMap((kind) =>
    profile.categories[kind].map((name, position) => ({ companyId, kind, name, position })),
  );
  if (rows.length) await tx.insert(cat).values(rows).onConflictDoNothing();
}

/**
 * Dados de exemplo do segmento: produtos, serviços, profissionais com expediente e
 * um cliente com aniversário. Só cria o que a empresa ainda não tem com o mesmo nome,
 * então rodar de novo não duplica.
 */
export async function seedSampleData(tx: Tx, companyId: string, segment: Segment, modules: ModuleKey[]) {
  const sample = SEGMENT_PROFILES[segment].sample;
  const created = { products: 0, services: 0, professionals: 0, customers: 0 };
  const existing = async (table: typeof schema.products | typeof schema.services | typeof schema.professionals | typeof schema.customers) =>
    new Set(
      (await tx.select({ name: table.name }).from(table).where(eq(table.companyId, companyId))).map((r) => r.name.toLowerCase()),
    );

  if (modules.includes("produtos") && sample.products.length) {
    const have = await existing(schema.products);
    const rows = sample.products
      // Insumos só fazem sentido com compras ou produção ligadas.
      .filter((x) => x.sellable !== false || modules.includes("compras") || modules.includes("producao"))
      .filter((x) => !have.has(x.name.toLowerCase()))
      .map((x) => ({ ...x, companyId }));
    if (rows.length) {
      const inserted = await tx
        .insert(schema.products)
        .values(rows)
        .returning({ id: schema.products.id, stockQty: schema.products.stockQty, costCents: schema.products.costCents });
      // Estoque inicial entra no histórico de movimentações.
      const moves = inserted
        .filter((r) => Number(r.stockQty) !== 0)
        .map((r) => ({
          companyId,
          productId: r.id,
          quantity: r.stockQty,
          balanceAfter: r.stockQty,
          unitCostCents: r.costCents,
          reason: "estoque_inicial" as const,
          notes: "Exemplo do cadastro inicial",
        }));
      if (moves.length) await tx.insert(schema.stockMovements).values(moves);
    }
    created.products = rows.length;
  }
  if (modules.includes("producao") && sample.recipes?.length) {
    const all = await tx
      .select({ id: schema.products.id, name: schema.products.name, recipeYield: schema.products.recipeYield })
      .from(schema.products)
      .where(eq(schema.products.companyId, companyId));
    const byName = new Map(all.map((r) => [r.name.toLowerCase(), r]));
    for (const recipe of sample.recipes) {
      const product = byName.get(recipe.product.toLowerCase());
      const items = recipe.items.map((i) => ({ ...i, row: byName.get(i.ingredient.toLowerCase()) }));
      if (!product || product.recipeYield || items.some((i) => !i.row)) continue;
      await tx.update(schema.products).set({ recipeYield: recipe.yield }).where(eq(schema.products.id, product.id));
      await tx.insert(schema.recipeItems).values(
        items.map((i, position) => ({ companyId, productId: product.id, ingredientId: i.row!.id, quantity: i.quantity, position })),
      );
    }
  }
  if (modules.includes("compras") && sample.suppliers?.length) {
    const have = new Set(
      (await tx.select({ name: schema.suppliers.name }).from(schema.suppliers).where(eq(schema.suppliers.companyId, companyId))).map((r) =>
        r.name.toLowerCase(),
      ),
    );
    const rows = sample.suppliers.filter((n) => !have.has(n.toLowerCase())).map((name) => ({ companyId, name }));
    if (rows.length) await tx.insert(schema.suppliers).values(rows);
  }
  if (modules.includes("servicos") && sample.services.length) {
    const have = await existing(schema.services);
    const rows = sample.services.filter((x) => !have.has(x.name.toLowerCase())).map((x) => ({ ...x, companyId }));
    if (rows.length) await tx.insert(schema.services).values(rows);
    created.services = rows.length;
  }
  if (modules.includes("agenda") && sample.professionals.length) {
    const have = await existing(schema.professionals);
    for (const name of sample.professionals.filter((n) => !have.has(n.toLowerCase()))) {
      const [pro] = await tx.insert(schema.professionals).values({ companyId, name }).returning({ id: schema.professionals.id });
      await tx.insert(schema.professionalHours).values(SAMPLE_HOURS.map((h) => ({ ...h, companyId, professionalId: pro.id })));
      created.professionals++;
    }
  }
  const have = await existing(schema.customers);
  if (!have.has("cliente exemplo")) {
    // Aniversário daqui a 3 dias, para o aviso de aniversariantes aparecer logo no painel.
    const [{ birth }] = await tx.execute<{ birth: string }>(
      sql`select to_char((now() at time zone 'America/Sao_Paulo')::date + 3 - interval '30 years', 'YYYY-MM-DD') as birth`,
    ).then((r) => r.rows);
    await tx.insert(schema.customers).values({
      companyId,
      name: "Cliente exemplo",
      phone: "11999999999",
      birthDate: birth,
      notes: "Cadastro de exemplo criado na configuração inicial. Pode apagar.",
    });
    created.customers = 1;
  }
  return created;
}

export type SetupInput = {
  segment: Segment;
  modules: ModuleKey[];
  terms: Record<string, string> | null;
  sample: boolean;
};

/** Cadastro inicial (e mudanças em Configurações): grava segmento, módulos e termos e cria categorias. */
export async function applySetup(companyId: string, input: SetupInput, opts: { finishOnboarding?: boolean } = {}) {
  return db.transaction(async (tx) => {
    await tx
      .update(schema.companies)
      .set({
        segment: input.segment,
        modules: input.modules,
        terms: input.terms,
        ...(opts.finishOnboarding ? { onboardedAt: new Date() } : {}),
      })
      .where(eq(schema.companies.id, companyId));
    await seedCategories(tx, companyId, input.segment);
    return input.sample ? seedSampleData(tx, companyId, input.segment, input.modules) : null;
  });
}

/* ----------------------------- categorias ------------------------------ */

export async function listCategoryRows(companyId: string, kind?: CategoryKind) {
  return db
    .select()
    .from(cat)
    .where(and(eq(cat.companyId, companyId), kind ? eq(cat.kind, kind) : undefined))
    .orderBy(asc(cat.kind), asc(cat.position), asc(cat.name));
}

/**
 * Sugestões para o campo "Categoria" de produtos e serviços: as cadastradas
 * em Configurações e as que já foram usadas nos cadastros.
 */
export async function categorySuggestions(companyId: string, kind: "produto" | "servico") {
  const table = kind === "produto" ? schema.products : schema.services;
  const [own, used] = await Promise.all([
    listCategoryRows(companyId, kind),
    db
      .selectDistinct({ category: table.category })
      .from(table)
      .where(and(eq(table.companyId, companyId), sql`${table.category} is not null`))
      .limit(200),
  ]);
  const names = [...own.map((c) => c.name), ...used.map((u) => u.category!)];
  return [...new Map(names.map((n) => [n.toLowerCase(), n])).values()];
}

export async function countCatalog(companyId: string) {
  const [[p], [s]] = await Promise.all([
    db.select({ n: count() }).from(schema.products).where(eq(schema.products.companyId, companyId)),
    db.select({ n: count() }).from(schema.services).where(eq(schema.services.companyId, companyId)),
  ]);
  return p.n + s.n;
}
