"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { and, eq, sql } from "drizzle-orm";
import { z } from "zod";
import { db, schema } from "@/db";
import { companyNames, hashPassword, requirePermission, type CurrentSession } from "@/server/auth";
import { recordAccessEvent, type AccessEvent } from "@/server/access-events";
import { changeFunction, FUNCTION_EXISTS, insertFunction, lockFunction, removeFunction } from "@/server/functions";
import { unlockPerson } from "@/server/rate-limit";
import { lockTeam, NO_TEAM_ACCESS, provisionalPasswordProblem } from "@/server/team";
import { isUuid } from "@/lib/ids";
import {
  BEYOND_OWN_ACCESS,
  canManageMember,
  covers,
  effectivePermissions,
  normalizePermissions,
  passwordProblem,
  samePermissions,
  validateMemberChange,
  type Permission,
} from "@/lib/permissions";
import { formToObject, passwordField, zodErrors, type FormState } from "@/lib/validators";

const u = schema.users;
type Tx = Parameters<Parameters<typeof db.transaction>[0]>[0];

const functionNameField = z
  .string()
  .transform((v) => v.trim().replace(/\s+/g, " "))
  .pipe(
    z
      .string()
      .min(2, "Dê um nome para a função")
      .max(60, "Nome muito longo")
      .refine((v) => v.toLowerCase() !== "administrador", "Este nome é reservado para quem tem acesso total."),
  );

const newMemberSchema = z.object({
  name: z.string().trim().min(2, "Informe o nome").max(120, "Nome muito longo"),
  email: z.string().trim().toLowerCase().pipe(z.email("E-mail inválido").max(254, "E-mail muito longo")),
  password: passwordField,
});

const editMemberSchema = z.object({
  name: z.string().trim().min(2, "Informe o nome").max(120, "Nome muito longo"),
  active: z
    .string()
    .nullable()
    .optional()
    .transform((v) => v === "on"),
});

/**
 * Escolha de função e acessos do formulário. `function` traz "owner" (administrador), "new" (cadastra a função
 * `functionName` com os acessos marcados), "none" (sem função) ou o id de uma função da empresa.
 */
type AccessChoice = { kind: "owner" } | { kind: "new"; name: string; permissions: Permission[] } | { kind: "none" | "existing"; id: string | null; permissions: Permission[] };

function readAccess(form: FormData, allowNone: boolean): { choice: AccessChoice } | { errors: Record<string, string> } {
  const value = String(form.get("function") ?? "");
  if (value === "owner") return { choice: { kind: "owner" } };
  if (value !== "new" && !isUuid(value) && !(value === "none" && allowNone)) return { errors: { function: "Escolha a função" } };
  const permissions = normalizePermissions(form.getAll("permissions").map(String));
  const errors: Record<string, string> = permissions.length ? {} : { permissions: NO_PERMISSION };
  if (value === "new") {
    const name = functionNameField.safeParse(String(form.get("functionName") ?? ""));
    if (!name.success) errors.functionName = name.error.issues[0].message;
    else if (permissions.length) return { choice: { kind: "new", name: name.data, permissions } };
    return { errors };
  }
  if (!permissions.length) return { errors };
  return { choice: value === "none" ? { kind: "none", id: null, permissions } : { kind: "existing", id: value, permissions } };
}

/** Colunas de acesso da pessoa. Cadastra a função nova junto, na mesma transação. */
async function saveAccess(
  tx: Tx,
  session: CurrentSession,
  choice: AccessChoice,
): Promise<{ values: Pick<typeof u.$inferInsert, "role" | "permissions" | "functionId">; errors?: undefined } | { errors: Record<string, string>; values?: undefined }> {
  if (choice.kind === "owner") return { values: { role: "owner", permissions: null, functionId: null } };
  let functionId: string | null = null;
  if (choice.kind === "new") {
    functionId = await insertFunction(tx, session.companyId, choice.name, choice.permissions);
    if (!functionId) return { errors: { functionName: FUNCTION_EXISTS } };
  } else if (choice.id) {
    functionId = (await lockFunction(tx, session.companyId, choice.id, "share"))?.id ?? null;
    if (!functionId) return { errors: { function: "Esta função não existe mais. Escolha outra." } };
  }
  return { values: { role: "staff", permissions: choice.permissions, functionId } };
}

const NO_PERMISSION = "Marque pelo menos um acesso.";

function noPassword(form: FormData) {
  const v = formToObject(form);
  delete v.password;
  return v;
}

export async function createMember(_prev: FormState, form: FormData): Promise<FormState> {
  const session = await requirePermission("equipe");
  const parsed = newMemberSchema.safeParse(formToObject(form));
  const access = readAccess(form, false);
  if (!parsed.success || "errors" in access) {
    return {
      errors: { ...(parsed.success ? {} : zodErrors(parsed.error)), ...("errors" in access ? access.errors : {}) },
      values: noPassword(form),
    };
  }
  const data = parsed.data;
  const { choice } = access;
  const weak = passwordProblem(data.password, { name: data.name, email: data.email, company: await companyNames() });
  if (weak) return { errors: { password: weak }, values: noPassword(form) };
  const [exists] = await db.select({ id: u.id }).from(u).where(eq(u.email, data.email)).limit(1);
  if (exists) return { errors: { email: "Este e-mail já tem acesso ao sistema" }, values: noPassword(form) };

  const passwordHash = await hashPassword(data.password);
  const errors = await db.transaction(async (tx): Promise<Record<string, string> | null> => {
    const { actor } = await lockTeam(tx, session);
    if (!actor) return { function: NO_TEAM_ACCESS };
    if (choice.kind === "owner" && actor.role !== "owner") return { function: "Só um administrador pode cadastrar outro administrador." };
    if (choice.kind !== "owner" && !covers(actor, choice.permissions)) return { permissions: BEYOND_OWN_ACCESS };
    const saved = await saveAccess(tx, session, choice);
    if (saved.errors) return saved.errors;
    const [created] = await tx.insert(u).values({
      companyId: session.companyId,
      name: data.name,
      email: data.email,
      ...saved.values,
      passwordHash,
      // Senha provisória: a pessoa cria a dela no primeiro acesso.
      mustChangePassword: true,
    }).returning({ id: u.id });
    await recordAccessEvent({ companyId: session.companyId, userId: created.id, actorId: session.userId, event: "acesso_criado" }, tx);
    return null;
  });
  if (errors) return { errors, values: noPassword(form) };
  revalidatePath("/equipe");
  redirect("/equipe?criado=1");
}

/** Trava a equipe e confere, com os dados de agora, se quem está agindo pode mexer nesta pessoa. */
async function lockTarget(tx: Tx, session: CurrentSession, id: string) {
  const { team, actor } = await lockTeam(tx, session);
  if (!actor) return { problem: NO_TEAM_ACCESS };
  const target = team.find((m) => m.id === id);
  if (!target) return { problem: "Pessoa não encontrada" };
  const problem = canManageMember(actor, target);
  return problem ? { problem } : { team, actor, target };
}

export async function updateMember(id: string, _prev: FormState, form: FormData): Promise<FormState> {
  const session = await requirePermission("equipe");
  const values = formToObject(form);
  const parsed = editMemberSchema.safeParse(values);
  if (!parsed.success) return { errors: zodErrors(parsed.error), values };
  const { name, active } = parsed.data;
  const where = and(eq(u.id, id), eq(u.companyId, session.companyId));

  // Ninguém muda o próprio acesso: aqui só o nome.
  if (id === session.userId) {
    await db.update(u).set({ name }).where(where);
    revalidatePath("/equipe", "layout");
    return { ok: true, message: "Alterações salvas." };
  }

  const access = readAccess(form, true);
  if ("errors" in access) return { errors: access.errors, values };
  const { choice } = access;
  const next = choice.kind === "owner" ? { role: "owner" as const } : { role: "staff" as const, permissions: choice.permissions };
  const failed = await db.transaction(async (tx): Promise<FormState | null> => {
    const locked = await lockTarget(tx, session, id);
    if (locked.problem !== undefined) return { message: locked.problem };
    const { team, actor, target } = locked;
    const problem = validateMemberChange(actor, team, target, { ...next, active }) ?? (await provisionalPasswordProblem(tx, team, target, next));
    if (problem) return { message: problem };
    const saved = await saveAccess(tx, session, choice);
    if (saved.errors) return { errors: saved.errors };

    // Virou ou deixou de ser administrador, ou mudou a situação: derruba as sessões e cancela o código de recuperação.
    const ownerChanged = (target.role === "owner") !== (next.role === "owner");
    const mustSignOut = ownerChanged || target.active !== active;
    await tx
      .update(u)
      .set({
        name,
        // Lida do banco a cada página: a mudança vale no próximo clique, sem derrubar a sessão.
        ...saved.values,
        active,
        ...(mustSignOut ? { sessionVersion: sql`${u.sessionVersion} + 1`, recoveryCodeHash: null } : {}),
      })
      .where(where);
    const event = (name: AccessEvent) => recordAccessEvent({ companyId: session.companyId, userId: id, actorId: session.userId, event: name }, tx);
    if (ownerChanged || !samePermissions(effectivePermissions(target), effectivePermissions(next))) await event("acesso_alterado");
    if (target.active !== active) await event(active ? "acesso_reativado" : "acesso_desativado");
    return null;
  });
  if (failed) return { ...failed, values };
  revalidatePath("/equipe", "layout");
  return { ok: true, message: "Alterações salvas." };
}

export async function resetMemberPassword(id: string, _prev: FormState, form: FormData): Promise<FormState> {
  const session = await requirePermission("equipe");
  // A própria senha só muda em Minha conta, que pede a senha atual.
  if (id === session.userId) return { message: "Para trocar a sua senha, use Minha conta." };
  const parsed = passwordField.safeParse(String(form.get("password") ?? ""));
  if (!parsed.success) return { errors: { password: parsed.error.issues[0].message } };
  const company = await companyNames();
  // Demorado de propósito: calculado antes, para não segurar a equipe travada.
  const passwordHash = await hashPassword(parsed.data);

  const result = await db.transaction(async (tx): Promise<FormState> => {
    const locked = await lockTarget(tx, session, id);
    if (locked.problem !== undefined) return { message: locked.problem };
    const { target } = locked;
    const weak = passwordProblem(parsed.data, { name: target.name, email: target.email, company });
    if (weak) return { errors: { password: weak } };
    await tx
      .update(u)
      // O código de recuperação cai junto: quem invadiu a conta pode ter gerado um para voltar.
      .set({ passwordHash, recoveryCodeHash: null, mustChangePassword: true, sessionVersion: sql`${u.sessionVersion} + 1` })
      .where(and(eq(u.id, id), eq(u.companyId, session.companyId)));
    // Quem esqueceu a senha costuma chegar aqui já bloqueado.
    await unlockPerson(target, tx);
    await recordAccessEvent({ companyId: session.companyId, userId: target.id, actorId: session.userId, event: "senha_restaurada" }, tx);
    return { ok: true, message: `Senha provisória definida. ${target.name} vai criar a própria senha no próximo acesso.` };
  });
  if (result.ok) revalidatePath("/equipe", "layout");
  return result;
}

/** Libera quem errou a senha demais, sem trocar a senha. */
export async function unlockMember(id: string): Promise<FormState> {
  const session = await requirePermission("equipe");
  const result = await db.transaction(async (tx): Promise<FormState> => {
    const locked = await lockTarget(tx, session, id);
    if (locked.problem !== undefined) return { message: locked.problem };
    const { target } = locked;
    await unlockPerson(target, tx);
    await recordAccessEvent({ companyId: session.companyId, userId: target.id, actorId: session.userId, event: "desbloqueado" }, tx);
    return { ok: true, message: `${target.name} já pode tentar entrar de novo.` };
  });
  if (result.ok) revalidatePath("/equipe", "layout");
  return result;
}

function readFunction(form: FormData): { name: string; permissions: Permission[] } | { errors: Record<string, string> } {
  const name = functionNameField.safeParse(String(form.get("name") ?? ""));
  const permissions = normalizePermissions(form.getAll("permissions").map(String));
  if (name.success && permissions.length) return { name: name.data, permissions };
  return {
    errors: {
      ...(name.success ? {} : { name: name.error.issues[0].message }),
      ...(permissions.length ? {} : { permissions: NO_PERMISSION }),
    },
  };
}

export async function createFunction(_prev: FormState, form: FormData): Promise<FormState> {
  const session = await requirePermission("equipe");
  const values = formToObject(form);
  const data = readFunction(form);
  if ("errors" in data) return { errors: data.errors, values };
  const errors = await db.transaction(async (tx): Promise<Record<string, string> | null> => {
    const { actor } = await lockTeam(tx, session);
    if (!actor) return { permissions: NO_TEAM_ACCESS };
    if (!covers(actor, data.permissions)) return { permissions: BEYOND_OWN_ACCESS };
    return (await insertFunction(tx, session.companyId, data.name, data.permissions)) ? null : { name: FUNCTION_EXISTS };
  });
  if (errors) return { errors, values };
  revalidatePath("/equipe", "layout");
  redirect("/equipe/funcoes");
}

export async function updateFunction(id: string, _prev: FormState, form: FormData): Promise<FormState> {
  const session = await requirePermission("equipe");
  const values = formToObject(form);
  if (!isUuid(id)) return { message: "Função não encontrada" };
  const data = readFunction(form);
  if ("errors" in data) return { errors: data.errors, values };
  const result = await changeFunction(session, id, {
    ...data,
    applyToMembers: form.get("applyToMembers") === "on",
    align: form.getAll("align").map(String),
  });
  if (!result.ok) return result.field ? { errors: { [result.field]: result.message }, values } : { message: result.message, values };
  revalidatePath("/equipe", "layout");
  const people = result.updated === 1 ? " 1 pessoa atualizada." : result.updated ? ` ${result.updated} pessoas atualizadas.` : "";
  return { ok: true, message: `Função salva.${people}` };
}

export async function deleteFunction(id: string): Promise<void> {
  const session = await requirePermission("equipe");
  // A tela já esconde o botão de quem não pode; se mesmo assim chegar aqui, nada muda.
  if (isUuid(id)) await removeFunction(session, id);
  revalidatePath("/equipe", "layout");
  redirect("/equipe/funcoes");
}
