"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { eq } from "drizzle-orm";
import { z } from "zod";
import { db, schema } from "@/db";
import { companyNames, createSession, hashPassword, requireSession, requireSignedIn, verifyPassword } from "@/server/auth";
import { recordAccessEvent } from "@/server/access-events";
import { rememberDevice } from "@/server/device";
import { newRecoveryCode, recoveryCodeHash } from "@/lib/recovery";
import { passwordProblem } from "@/lib/permissions";
import { forgive, lockMessage, reservePasswordCheck } from "@/server/rate-limit";
import { formToObject, passwordField, zodErrors, type FormState } from "@/lib/validators";

const u = schema.users;

const changePasswordSchema = z
  .object({
    current: z.string().min(1, "Informe a senha atual"),
    password: passwordField,
    confirm: z.string(),
  })
  .refine((d) => d.password === d.confirm, { path: ["confirm"], message: "As senhas não conferem" })
  .refine((d) => d.password !== d.current, { path: ["password"], message: "Use uma senha diferente da atual" });

/**
 * Troca a própria senha. Desconecta os outros aparelhos (sobe a versão da sessão) e
 * mantém este conectado com um cookie novo.
 */
export async function changeOwnPassword(_prev: FormState, form: FormData): Promise<FormState> {
  const session = await requireSignedIn();
  const parsed = changePasswordSchema.safeParse(formToObject(form));
  if (!parsed.success) return { errors: zodErrors(parsed.error) };
  const attempt = await reservePasswordCheck(session.userId);
  if (attempt.lockMinutes > 0) return { errors: { current: lockMessage(attempt.lockMinutes) } };
  const [user] = await db.select().from(u).where(eq(u.id, session.userId)).limit(1);
  if (!user || !(await verifyPassword(parsed.data.current, user.passwordHash))) {
    return { errors: { current: "Senha atual incorreta" } };
  }
  await forgive(attempt);
  const weak = passwordProblem(parsed.data.password, { name: user.name, email: user.email, company: await companyNames() });
  if (weak) return { errors: { password: weak } };
  const [updated] = await db
    .update(u)
    .set({
      passwordHash: await hashPassword(parsed.data.password),
      mustChangePassword: false,
      sessionVersion: user.sessionVersion + 1,
    })
    .where(eq(u.id, user.id))
    .returning();
  await createSession(updated);
  await rememberDevice(updated);
  if (form.get("forced") === "1") redirect("/painel");
  // O código no papel continua valendo, para a pessoa não ficar sem saída sem perceber.
  const codeHint = updated.recoveryCodeHash ? " Se trocou por desconfiar de alguém, gere também outro código de recuperação." : "";
  return { ok: true, message: `Senha alterada. Os outros aparelhos foram desconectados.${codeHint}` };
}

/**
 * Gera o código de recuperação do dono (o anterior deixa de valer). Pede a senha: quem achar o
 * computador aberto não pode levar uma chave da conta. O código volta só nesta resposta.
 */
export async function createRecoveryCode(_prev: FormState & { code?: string }, form: FormData): Promise<FormState & { code?: string }> {
  const session = await requireSession();
  if (session.role !== "owner") return { message: "O código de recuperação é só do administrador (dono)." };
  const attempt = await reservePasswordCheck(session.userId);
  if (attempt.lockMinutes > 0) return { errors: { recoveryPassword: lockMessage(attempt.lockMinutes) } };
  const [user] = await db.select().from(u).where(eq(u.id, session.userId)).limit(1);
  if (!user || !(await verifyPassword(String(form.get("recoveryPassword") ?? "").slice(0, 200), user.passwordHash))) {
    return { errors: { recoveryPassword: "Senha incorreta" } };
  }
  await forgive(attempt);
  const code = newRecoveryCode();
  await db.transaction(async (tx) => {
    await tx.update(u).set({ recoveryCodeHash: recoveryCodeHash(code) }).where(eq(u.id, user.id));
    await recordAccessEvent({ companyId: user.companyId, userId: user.id, actorId: user.id, event: "codigo_gerado" }, tx);
  });
  return { ok: true, code };
}

export async function updateOwnProfile(_prev: FormState, form: FormData): Promise<FormState> {
  const session = await requireSession();
  const parsed = z.object({ name: z.string().trim().min(2, "Informe seu nome").max(120, "Nome muito longo") }).safeParse(formToObject(form));
  if (!parsed.success) return { errors: zodErrors(parsed.error) };
  await db.update(u).set({ name: parsed.data.name }).where(eq(u.id, session.userId));
  revalidatePath("/", "layout");
  return { ok: true, message: "Nome atualizado." };
}

/** Sai de todos os aparelhos (inclusive este). */
export async function logoutEverywhere() {
  const session = await requireSession();
  const [user] = await db.select({ v: u.sessionVersion }).from(u).where(eq(u.id, session.userId)).limit(1);
  await db.update(u).set({ sessionVersion: (user?.v ?? 0) + 1 }).where(eq(u.id, session.userId));
  redirect("/login");
}
