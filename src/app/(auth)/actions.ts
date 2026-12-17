"use server";

import { redirect } from "next/navigation";
import { eq } from "drizzle-orm";
import { db, schema } from "@/db";
import { createSession, destroySession, hashPassword, verifyPassword } from "@/server/auth";
import { formToObject, loginSchema, signupSchema, zodErrors, type FormState } from "@/lib/validators";

function withoutPassword(form: FormData) {
  const values = formToObject(form);
  delete values.password;
  return values;
}

export async function signupAction(_prev: FormState, form: FormData): Promise<FormState> {
  const parsed = signupSchema.safeParse(formToObject(form));
  if (!parsed.success) return { errors: zodErrors(parsed.error), values: withoutPassword(form) };
  const data = parsed.data;

  const [existing] = await db
    .select({ id: schema.users.id })
    .from(schema.users)
    .where(eq(schema.users.email, data.email))
    .limit(1);
  if (existing) return { errors: { email: "Já existe uma conta com este e-mail" }, values: withoutPassword(form) };

  const passwordHash = await hashPassword(data.password);
  const { user, company } = await db.transaction(async (tx) => {
    const [company] = await tx
      .insert(schema.companies)
      .values({ name: data.companyName, segment: data.segment })
      .returning();
    const [user] = await tx
      .insert(schema.users)
      .values({ companyId: company.id, name: data.name, email: data.email, passwordHash, role: "owner" })
      .returning();
    return { user, company };
  });

  await createSession({ userId: user.id, companyId: company.id, role: user.role, name: user.name });
  redirect("/painel");
}

export async function loginAction(_prev: FormState, form: FormData): Promise<FormState> {
  const parsed = loginSchema.safeParse(formToObject(form));
  if (!parsed.success) return { errors: zodErrors(parsed.error), values: withoutPassword(form) };

  const [user] = await db
    .select()
    .from(schema.users)
    .where(eq(schema.users.email, parsed.data.email))
    .limit(1);
  const ok = user && user.active && (await verifyPassword(parsed.data.password, user.passwordHash));
  if (!ok) return { message: "E-mail ou senha incorretos", values: withoutPassword(form) };

  await createSession({ userId: user.id, companyId: user.companyId, role: user.role, name: user.name });
  redirect("/painel");
}

export async function logoutAction() {
  await destroySession();
  redirect("/login");
}
