"use server";

import { redirect } from "next/navigation";
import { eq } from "drizzle-orm";
import { db, schema } from "@/db";
import { rememberCompany } from "@/server/branding";
import { createSession, destroySession, hashPassword, verifyPassword } from "@/server/auth";
import { clientIp, lockMessage, loginSucceeded, reserveLogin, reserveSignup } from "@/server/rate-limit";
import { formToObject, loginSchema, signupSchema, zodErrors, type FormState } from "@/lib/validators";

// Hash de uma senha qualquer, usado quando o e-mail não existe (tempo de resposta igual).
const DUMMY_HASH = "$2b$10$ZTF33ku1bdvjiIdZ//5oI.yxgFzx8l4MINGqiNlRS7PTqUqkHa1i2";

function withoutPassword(form: FormData) {
  const values = formToObject(form);
  delete values.password;
  return values;
}

export async function signupAction(_prev: FormState, form: FormData): Promise<FormState> {
  const parsed = signupSchema.safeParse(formToObject(form));
  if (!parsed.success) return { errors: zodErrors(parsed.error), values: withoutPassword(form) };
  const data = parsed.data;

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
  await rememberCompany(user.companyId);
  redirect("/configurar");
}

export async function loginAction(_prev: FormState, form: FormData): Promise<FormState> {
  const parsed = loginSchema.safeParse(formToObject(form));
  if (!parsed.success) return { errors: zodErrors(parsed.error), values: withoutPassword(form) };

  const { email, password } = parsed.data;
  const ip = await clientIp();
  const attempt = await reserveLogin(email, ip);
  if (attempt.lockMinutes > 0) return { message: lockMessage(attempt.lockMinutes), values: withoutPassword(form) };

  const [user] = await db.select().from(schema.users).where(eq(schema.users.email, email)).limit(1);
  // Compara mesmo sem usuário, para não revelar pelo tempo de resposta quais e-mails existem.
  const ok = await verifyPassword(password, user?.passwordHash ?? DUMMY_HASH);
  if (!user || !ok || !user.active) {
    return {
      message: user && ok && !user.active ? "Seu acesso foi desativado. Fale com o dono da empresa." : "E-mail ou senha incorretos",
      values: withoutPassword(form),
    };
  }

  await loginSucceeded(email, ip, attempt);
  await db.update(schema.users).set({ lastLoginAt: new Date() }).where(eq(schema.users.id, user.id));
  await createSession(user);
  await rememberCompany(user.companyId);
  redirect(user.mustChangePassword ? "/trocar-senha" : "/painel");
}

export async function logoutAction() {
  await destroySession();
  redirect("/login");
}
