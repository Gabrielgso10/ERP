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
import { can, isManager, type Permission } from "@/lib/permissions";
import type { User } from "@/db/schema";

export async function hashPassword(password: string) {
  return bcrypt.hash(password, 10);
}

export async function verifyPassword(password: string, hash: string) {
  return bcrypt.compare(password, hash);
}

/** Cria o cookie de sessão de um usuário (lido do banco, para levar papel e versão atuais). */
export async function createSession(user: Pick<User, "id" | "companyId" | "role" | "name" | "sessionVersion">) {
  const token = await signSession({
    userId: user.id,
    companyId: user.companyId,
    role: user.role,
    name: user.name,
    ver: user.sessionVersion,
  });
  const store = await cookies();
  store.set(SESSION_COOKIE, token, {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production" && process.env.INSECURE_COOKIES !== "1",
    sameSite: "lax",
    path: "/",
    maxAge: SESSION_TTL_SECONDS,
  });
}

export async function destroySession() {
  const store = await cookies();
  store.delete(SESSION_COOKIE);
}

export type CurrentSession = SessionPayload & { mustChangePassword: boolean; permissions: string[] | null };

/**
 * Sessão atual (ou null). Confere no banco a cada requisição: usuário ativo, mesma empresa e
 * mesma versão de sessão. Papel, permissões e nome vêm do banco, então trocar o acesso de alguém vale na hora.
 */
export const getSession = cache(async (): Promise<CurrentSession | null> => {
  const store = await cookies();
  const session = await verifySession(store.get(SESSION_COOKIE)?.value);
  if (!session) return null;
  const [user] = await db
    .select({
      id: schema.users.id,
      role: schema.users.role,
      permissions: schema.users.permissions,
      name: schema.users.name,
      sessionVersion: schema.users.sessionVersion,
      mustChangePassword: schema.users.mustChangePassword,
    })
    .from(schema.users)
    .where(
      and(
        eq(schema.users.id, session.userId),
        eq(schema.users.companyId, session.companyId),
        eq(schema.users.active, true),
      ),
    )
    .limit(1);
  if (!user || user.sessionVersion !== session.ver) return null;
  return { ...session, role: user.role, permissions: user.permissions, name: user.name, mustChangePassword: user.mustChangePassword };
});

/** Use em toda página/ação autenticada: redireciona para /login se não houver sessão. */
export async function requireSession(): Promise<CurrentSession> {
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

/** Página ou ação que exige uma permissão: quem não tem volta para o painel (que é aberto a todos). */
export async function requirePermission(permission: Permission): Promise<CurrentSession> {
  const session = await requireSession();
  if (!can(session, permission)) redirect("/painel");
  return session;
}

/** Equipe, configurações e o que mais for sempre do dono ou do gerente. Funcionário volta para o painel. */
export async function requireManager(): Promise<CurrentSession> {
  const session = await requireSession();
  if (!isManager(session.role)) redirect("/painel");
  return session;
}
