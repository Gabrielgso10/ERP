"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { and, eq, sql } from "drizzle-orm";
import { z } from "zod";
import { db, schema } from "@/db";
import { companyNames, hashPassword, requireManager } from "@/server/auth";
import { recordAccessEvent } from "@/server/access-events";
import { unlockPerson } from "@/server/rate-limit";
import { listTeam } from "@/server/team";
import { isUuid } from "@/lib/ids";
import { canManageMember, normalizePermissions, passwordProblem, validateMemberChange, type Role } from "@/lib/permissions";
import { formToObject, passwordField, zodErrors, type FormState } from "@/lib/validators";

const u = schema.users;
const roleField = z.enum(["owner", "admin", "staff"], { message: "Escolha o tipo de acesso" });

const newMemberSchema = z.object({
  name: z.string().trim().min(2, "Informe o nome").max(120, "Nome muito longo"),
  email: z.string().trim().toLowerCase().pipe(z.email("E-mail inválido").max(254, "E-mail muito longo")),
  role: roleField,
  password: passwordField,
});

const editMemberSchema = z.object({
  name: z.string().trim().min(2, "Informe o nome").max(120, "Nome muito longo"),
  role: roleField,
  active: z
    .string()
    .nullable()
    .optional()
    .transform((v) => v === "on"),
});

/** Lista do que o funcionário acessa; dono e gerente não usam (nulo). Vazia = nada escolhido. */
function readPermissions(form: FormData, role: Role) {
  return role === "staff" ? normalizePermissions(form.getAll("permissions").map(String)) : null;
}
const NO_PERMISSION = "Marque pelo menos um acesso para esta pessoa.";

function noPassword(form: FormData) {
  const v = formToObject(form);
  delete v.password;
  return v;
}

export async function createMember(_prev: FormState, form: FormData): Promise<FormState> {
  const session = await requireManager();
  const parsed = newMemberSchema.safeParse(formToObject(form));
  if (!parsed.success) return { errors: zodErrors(parsed.error), values: noPassword(form) };
  const data = parsed.data;
  if (data.role === "owner" && session.role !== "owner") {
    return { errors: { role: "Só um dono pode cadastrar outro dono." }, values: noPassword(form) };
  }
  const weak = passwordProblem(data.password, { name: data.name, email: data.email, company: await companyNames() });
  if (weak) return { errors: { password: weak }, values: noPassword(form) };
  const permissions = readPermissions(form, data.role);
  if (permissions?.length === 0) return { errors: { permissions: NO_PERMISSION }, values: noPassword(form) };
  const [exists] = await db.select({ id: u.id }).from(u).where(eq(u.email, data.email)).limit(1);
  if (exists) return { errors: { email: "Este e-mail já tem acesso ao sistema" }, values: noPassword(form) };

  await db.insert(u).values({
    companyId: session.companyId,
    name: data.name,
    email: data.email,
    role: data.role,
    permissions,
    passwordHash: await hashPassword(data.password),
    // Senha provisória: a pessoa cria a dela no primeiro acesso.
    mustChangePassword: true,
  });
  revalidatePath("/equipe");
  redirect("/equipe?criado=1");
}

async function loadTarget(companyId: string, id: string) {
  if (!isUuid(id)) return null;
  const [row] = await db
    .select({ id: u.id, role: u.role, active: u.active, name: u.name, email: u.email })
    .from(u)
    .where(and(eq(u.id, id), eq(u.companyId, companyId)))
    .limit(1);
  return row ?? null;
}

export async function updateMember(id: string, _prev: FormState, form: FormData): Promise<FormState> {
  const session = await requireManager();
  const parsed = editMemberSchema.safeParse(formToObject(form));
  if (!parsed.success) return { errors: zodErrors(parsed.error), values: formToObject(form) };
  const permissions = readPermissions(form, parsed.data.role);
  if (permissions?.length === 0) return { errors: { permissions: NO_PERMISSION }, values: formToObject(form) };
  const target = await loadTarget(session.companyId, id);
  if (!target) return { message: "Pessoa não encontrada" };

  const team = await listTeam(session.companyId);
  const problem = validateMemberChange(
    { id: session.userId, role: session.role },
    team,
    target,
    { role: parsed.data.role as Role, active: parsed.data.active },
  );
  if (problem) return { message: problem, values: formToObject(form) };

  const accessChanged = target.role !== parsed.data.role || target.active !== parsed.data.active;
  await db
    .update(u)
    .set({
      name: parsed.data.name,
      role: parsed.data.role,
      // Lida do banco a cada página: a mudança vale no próximo clique, sem derrubar a sessão.
      permissions,
      active: parsed.data.active,
      // Mudou papel ou foi desativado: derruba as sessões abertas e cancela o código de recuperação dessa pessoa.
      ...(accessChanged ? { sessionVersion: sql`${u.sessionVersion} + 1`, recoveryCodeHash: null } : {}),
    })
    .where(and(eq(u.id, id), eq(u.companyId, session.companyId)));
  revalidatePath("/equipe");
  return { ok: true, message: "Alterações salvas." };
}

export async function resetMemberPassword(id: string, _prev: FormState, form: FormData): Promise<FormState> {
  const session = await requireManager();
  const target = await loadTarget(session.companyId, id);
  if (!target) return { message: "Pessoa não encontrada" };
  // A própria senha só muda em Minha conta, que pede a senha atual.
  if (target.id === session.userId) return { message: "Para trocar a sua senha, use Minha conta." };
  const problem = canManageMember({ id: session.userId, role: session.role }, target);
  if (problem) return { message: problem };
  const parsed = passwordField.safeParse(String(form.get("password") ?? ""));
  if (!parsed.success) return { errors: { password: parsed.error.issues[0].message } };
  const weak = passwordProblem(parsed.data, { name: target.name, email: target.email, company: await companyNames() });
  if (weak) return { errors: { password: weak } };

  const passwordHash = await hashPassword(parsed.data);
  await db.transaction(async (tx) => {
    await tx
      .update(u)
      // O código de recuperação cai junto: quem invadiu a conta pode ter gerado um para voltar.
      .set({ passwordHash, recoveryCodeHash: null, mustChangePassword: true, sessionVersion: sql`${u.sessionVersion} + 1` })
      .where(and(eq(u.id, id), eq(u.companyId, session.companyId)));
    // Quem esqueceu a senha costuma chegar aqui já bloqueado.
    await unlockPerson(target, tx);
    await recordAccessEvent({ companyId: session.companyId, userId: target.id, actorId: session.userId, event: "senha_restaurada" }, tx);
  });
  revalidatePath("/equipe", "layout");
  return { ok: true, message: `Senha provisória definida. ${target.name} vai criar a própria senha no próximo acesso.` };
}

/** Libera quem errou a senha demais, sem trocar a senha. */
export async function unlockMember(id: string): Promise<FormState> {
  const session = await requireManager();
  const target = await loadTarget(session.companyId, id);
  if (!target) return { message: "Pessoa não encontrada" };
  const problem = canManageMember({ id: session.userId, role: session.role }, target);
  if (problem) return { message: problem };
  await db.transaction(async (tx) => {
    await unlockPerson(target, tx);
    await recordAccessEvent({ companyId: session.companyId, userId: target.id, actorId: session.userId, event: "desbloqueado" }, tx);
  });
  revalidatePath("/equipe", "layout");
  return { ok: true, message: `${target.name} já pode tentar entrar de novo.` };
}
