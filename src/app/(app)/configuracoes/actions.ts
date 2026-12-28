"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { and, eq } from "drizzle-orm";
import { db, schema } from "@/db";
import type { CategoryKind } from "@/db/schema";
import { getCurrentCompany, requirePermission } from "@/server/auth";
import { applySetup, seedSampleData } from "@/server/setup";
import { isUuid } from "@/lib/ids";
import { companyModules, normalizeModules, SEGMENT_VALUES, termOverrides, TERM_FIELDS, type Segment } from "@/lib/segments";
import type { FormState } from "@/lib/validators";

function parseSetup(form: FormData) {
  const segment = String(form.get("segment") ?? "");
  if (!(SEGMENT_VALUES as readonly string[]).includes(segment)) return null;
  const modules = normalizeModules(form.getAll("modules").map(String));
  const termsInput = Object.fromEntries(TERM_FIELDS.map((f) => [f.key, form.get(`term_${f.key}`)?.toString()]));
  return {
    segment: segment as Segment,
    modules,
    terms: termOverrides(segment as Segment, termsInput),
    sample: form.get("sample") === "on",
  };
}

/** Cadastro inicial: grava as escolhas, cria categorias (e exemplos, se pedido) e vai para o painel. */
export async function finishOnboarding(_prev: FormState, form: FormData): Promise<FormState> {
  const session = await requirePermission("configuracoes");
  const input = parseSetup(form);
  if (!input) return { message: "Escolha o tipo de negócio" };
  await applySetup(session.companyId, input, { finishOnboarding: true });
  revalidatePath("/", "layout");
  redirect("/painel?bemvindo=1");
}

/** Configurações: troca segmento, módulos e nomes das telas. */
export async function saveSettings(_prev: FormState, form: FormData): Promise<FormState> {
  const session = await requirePermission("configuracoes");
  const input = parseSetup(form);
  if (!input) return { message: "Escolha o tipo de negócio" };
  await applySetup(session.companyId, { ...input, sample: false });
  revalidatePath("/", "layout");
  return { ok: true, message: "Configurações salvas." };
}

// eslint-disable-next-line @typescript-eslint/no-unused-vars -- assinatura exigida pelo useActionState
export async function loadSampleData(_prev?: FormState): Promise<FormState> {
  const session = await requirePermission("configuracoes");
  const company = await getCurrentCompany();
  const created = await db.transaction((tx) => seedSampleData(tx, session.companyId, company.segment, companyModules(company)));
  revalidatePath("/", "layout");
  const total = created.products + created.services + created.professionals + created.customers;
  return {
    ok: true,
    message: total
      ? `Criados: ${created.products} produto(s), ${created.services} serviço(s), ${created.professionals} profissional(is) e ${created.customers} cliente(s) de exemplo.`
      : "Os dados de exemplo já existem.",
  };
}

const KINDS: CategoryKind[] = ["produto", "servico", "pagar", "receber"];

export async function addCategory(_prev: FormState, form: FormData): Promise<FormState> {
  const session = await requirePermission("configuracoes");
  const kind = String(form.get("kind")) as CategoryKind;
  const name = String(form.get("name") ?? "").trim().slice(0, 60);
  if (!KINDS.includes(kind)) return { message: "Tipo inválido" };
  if (name.length < 2) return { message: "Informe o nome da categoria" };
  const inserted = await db
    .insert(schema.categories)
    .values({ companyId: session.companyId, kind, name, position: 99 })
    .onConflictDoNothing()
    .returning({ id: schema.categories.id });
  revalidatePath("/configuracoes");
  return inserted.length ? { ok: true, message: `Categoria "${name}" criada.` } : { message: "Essa categoria já existe." };
}

export async function deleteCategory(id: string) {
  const session = await requirePermission("configuracoes");
  if (isUuid(id)) {
    await db
      .delete(schema.categories)
      .where(and(eq(schema.categories.id, id), eq(schema.categories.companyId, session.companyId)));
  }
  revalidatePath("/configuracoes");
}
