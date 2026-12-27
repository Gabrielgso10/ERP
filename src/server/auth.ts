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

/** Sessão mesmo com a senha provisória pendente. Só para a tela e a ação de criar a senha e para o visual da empresa. */
export async function requireSignedIn(): Promise<CurrentSession> {
  const session = await getSession();
  if (!session) redirect("/login");
  return session;
}

/**
 * Use em toda página/ação autenticada: redireciona para /login se não houver sessão e para
 * /trocar-senha enquanto a pessoa estiver com a senha provisória, que outra pessoa conhece.
 */
export async function requireSession(): Promise<CurrentSession> {
  const session = await requireSignedIn();
  if (session.mustChangePassword) redirect("/trocar-senha");
  return session;
}

/** Para rotas que respondem arquivo (sem redirecionar): sessão pronta para uso, ou null. */
export async function getActiveSession(): Promise<CurrentSession | null> {
  const session = await getSession();
  return session && !session.mustChangePassword ? session : null;
}

export const getCurrentCompany = cache(async () => {
  const session = await requireSignedIn();
  const [company] = await db
    .select()
    .from(schema.companies)
    .where(eq(schema.companies.id, session.companyId))
    .limit(1);
  if (!company) redirect("/login");
  return company;
});

/** Nomes da empresa que não podem aparecer nas senhas da equipe (política de senha). */
export async function companyNames(): Promise<string> {
  const { name, tradeName } = await getCurrentCompany();
  return `${name} ${tradeName ?? ""}`;
}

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
