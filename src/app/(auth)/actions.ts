"use server";

import { redirect } from "next/navigation";
import { and, eq, sql } from "drizzle-orm";
import { z } from "zod";
import { db, schema } from "@/db";
import { passwordProblem } from "@/lib/permissions";
import { recoveryCodeHash } from "@/lib/recovery";
import { recordAccessEvent } from "@/server/access-events";
import { rememberCompany } from "@/server/branding";
import { knownDevice, rememberDevice } from "@/server/device";
import { createSession, destroySession, hashPassword, verifyPassword } from "@/server/auth";
import { clientIp, lockMessage, loginSucceeded, reserveLogin, reserveRecovery, reserveSignup, unlockPerson } from "@/server/rate-limit";
import { formToObject, loginSchema, passwordField, signupSchema, zodErrors, type FormState } from "@/lib/validators";

// Hash de uma senha qualquer, usado quando o e-mail não existe (tempo de resposta igual).
const DUMMY_HASH = "$2b$10$ZTF33ku1bdvjiIdZ//5oI.yxgFzx8l4MINGqiNlRS7PTqUqkHa1i2";

function withoutPassword(form: FormData) {
  const values = formToObject(form);
  delete values.password;
  delete values.confirm;
  delete values.code;
  return values;
}

export async function signupAction(_prev: FormState, form: FormData): Promise<FormState> {
  const parsed = signupSchema.safeParse(formToObject(form));
  if (!parsed.success) return { errors: zodErrors(parsed.error), values: withoutPassword(form) };
  const data = parsed.data;
  const weak = passwordProblem(data.password, { name: data.name, email: data.email, company: data.companyName });
  if (weak) return { errors: { password: weak }, values: withoutPassword(form) };

  const { lockMinutes } = await reserveSignup(await clientIp());
  if (lockMinutes > 0) return { message: lockMessage(lockMinutes, "Muitas contas criadas neste endereço"), values: withoutPassword(form) };

  const [existing] = await db
    .select({ id: schema.users.id })
    .from(schema.users)
    .where(eq(schema.users.email, data.email))
    .limit(1);
  if (existing) return { errors: { email: "Já existe uma conta com este e-mail" }, values: withoutPassword(form) };

  const passwordHash = await hashPassword(data.password);
  const { user } = await db.transaction(async (tx) => {
    const [company] = await tx
      .insert(schema.companies)
      .values({ name: data.companyName })
      .returning();
    const [user] = await tx
      .insert(schema.users)
      .values({ companyId: company.id, name: data.name, email: data.email, passwordHash, role: "owner" })
      .returning();
    return { user, company };
  });

  await createSession(user);
  await rememberDevice(user);
  await rememberCompany(user.companyId);
  redirect("/configurar");
}

export async function loginAction(_prev: FormState, form: FormData): Promise<FormState> {
  const parsed = loginSchema.safeParse(formToObject(form));
  if (!parsed.success) return { errors: zodErrors(parsed.error), values: withoutPassword(form) };

  const { email, password } = parsed.data;
  const ip = await clientIp();
  const [user] = await db.select().from(schema.users).where(eq(schema.users.email, email)).limit(1);
  const device = await knownDevice(user);
  const attempt = await reserveLogin(email, ip, undefined, device);
  if (attempt.lockMinutes > 0) {
    // Mesmo texto para qualquer e-mail: não revela se ele existe.
    return { message: `${lockMessage(attempt.lockMinutes)} Se tiver pressa, peça ao administrador para desbloquear.`, values: withoutPassword(form) };
  }

  // Compara mesmo sem usuário, para não revelar pelo tempo de resposta quais e-mails existem.
  const ok = await verifyPassword(password, user?.passwordHash ?? DUMMY_HASH);
  if (!user || !ok || !user.active) {
    return {
      message: user && ok && !user.active ? "Seu acesso foi desativado. Fale com o administrador da empresa." : "E-mail ou senha incorretos",
      values: withoutPassword(form),
    };
  }

  await loginSucceeded(email, ip, attempt, device);
  await db.update(schema.users).set({ lastLoginAt: new Date() }).where(eq(schema.users.id, user.id));
  await createSession(user);
  await rememberDevice(user);
  await rememberCompany(user.companyId);
  redirect(user.mustChangePassword ? "/trocar-senha" : "/painel");
}

export async function logoutAction() {
  await destroySession();
  redirect("/login");
}

const recoverSchema = z
  .object({
    email: loginSchema.shape.email,
    code: z.string().trim().min(1, "Informe o código").max(100, "Código inválido"),
    password: passwordField,
    confirm: z.string(),
  })
  .refine((d) => d.password === d.confirm, { path: ["confirm"], message: "As senhas não conferem" });

/**
 * O dono que esqueceu a senha entra com o código de recuperação, que vale uma vez. É a saída que não
 * depende de outra pessoa nem do bloqueio de login. Funcionário e gerente pedem ao administrador.
 */
export async function recoverPasswordAction(_prev: FormState, form: FormData): Promise<FormState> {
  const parsed = recoverSchema.safeParse(formToObject(form));
  if (!parsed.success) return { errors: zodErrors(parsed.error), values: withoutPassword(form) };
  const { email, code, password } = parsed.data;
  const attempt = await reserveRecovery(await clientIp());
  if (attempt.lockMinutes > 0) return { message: lockMessage(attempt.lockMinutes), values: withoutPassword(form) };

  const u = schema.users;
  const c = schema.companies;
  const matches = and(eq(u.email, email), eq(u.recoveryCodeHash, recoveryCodeHash(code)), eq(u.role, "owner"), eq(u.active, true));
  const invalid = { message: "E-mail ou código incorreto", values: withoutPassword(form) };
  const [owner] = await db
    .select({ name: u.name, company: c.name, tradeName: c.tradeName })
    .from(u)
    .innerJoin(c, eq(c.id, u.companyId))
    .where(matches)
    .limit(1);
  if (!owner) return invalid;
  const weak = passwordProblem(password, { name: owner.name, email, company: `${owner.company} ${owner.tradeName ?? ""}` });
  if (weak) return { errors: { password: weak }, values: withoutPassword(form) };

  const passwordHash = await hashPassword(password);
  const used = await db.transaction(async (tx) => {
    // A mesma condição no UPDATE: de dois pedidos simultâneos com o código, só um passa.
    const [user] = await tx
      .update(u)
      .set({ passwordHash, recoveryCodeHash: null, mustChangePassword: false, sessionVersion: sql`${u.sessionVersion} + 1` })
      .where(matches)
      .returning();
    if (!user) return false;
    await unlockPerson(user, tx);
    await recordAccessEvent({ companyId: user.companyId, userId: user.id, actorId: user.id, event: "senha_recuperada" }, tx);
    return true;
  });
  if (!used) return invalid;
  redirect("/login?recuperada=1");
}
