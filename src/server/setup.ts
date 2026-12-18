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
    const rows = sample.products.filter((x) => !have.has(x.name.toLowerCase())).map((x) => ({ ...x, companyId }));
    if (rows.length) await tx.insert(schema.products).values(rows);
    created.products = rows.length;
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
