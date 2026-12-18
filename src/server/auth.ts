import "server-only";
import { cache } from "react";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import bcrypt from "bcryptjs";
import { and, eq } from "drizzle-orm";
import { db, schema } from "@/db";
import {
  SESSION_COOKIE,
  SESSION_TTL_SECONDS,
  signSession,
  verifySession,
  type SessionPayload,
} from "@/lib/session";

export async function hashPassword(password: string) {
  return bcrypt.hash(password, 10);
}

export async function verifyPassword(password: string, hash: string) {
  return bcrypt.compare(password, hash);
}

export async function createSession(payload: SessionPayload) {
  const token = await signSession(payload);
  const store = await cookies();
  store.set(SESSION_COOKIE, token, {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax",
    path: "/",
    maxAge: SESSION_TTL_SECONDS,
  });
}

export async function destroySession() {
  const store = await cookies();
  store.delete(SESSION_COOKIE);
}

/** Sessão atual (ou null). Confere no banco se o usuário ainda está ativo. */
export const getSession = cache(async (): Promise<SessionPayload | null> => {
  const store = await cookies();
  const session = await verifySession(store.get(SESSION_COOKIE)?.value);
  if (!session) return null;
  const [user] = await db
    .select({ id: schema.users.id })
    .from(schema.users)
    .where(
      and(
        eq(schema.users.id, session.userId),
        eq(schema.users.companyId, session.companyId),
        eq(schema.users.active, true),
      ),
    )
    .limit(1);
  return user ? session : null;
});

/** Use em toda página/ação autenticada: redireciona para /login se não houver sessão. */
export async function requireSession(): Promise<SessionPayload> {
  const session = await getSession();
  if (!session) redirect("/login");
  return session;
}

export const getCurrentCompany = cache(async () => {
  const session = await requireSession();
  const [company] = await db
    .select()
    .from(schema.companies)
    .where(eq(schema.companies.id, session.companyId))
    .limit(1);
  if (!company) redirect("/login");
  return company;
});

/** Financeiro e relatórios: só dono e administrador. Funcionário volta para o painel. */
export async function requireManager(): Promise<SessionPayload> {
  const session = await requireSession();
  if (session.role === "staff") redirect("/painel");
  return session;
}
