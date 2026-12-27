import "server-only";
import { randomUUID } from "node:crypto";
import { and, eq, gte, inArray, lt, sql } from "drizzle-orm";
import { headers } from "next/headers";
import { db, schema } from "@/db";
import { clientAddress, LOGIN_LIMITS, lockedFor, signupLimit } from "@/lib/rate-limit";

const t = schema.loginAttempts;

/** Endereço do cliente (o Caddy repassa em X-Forwarded-For). */
export async function clientIp(): Promise<string> {
  return clientAddress((await headers()).get("x-forwarded-for"));
}

type Limit = { key: string; max: number; windowMinutes: number };
/** Tentativa já contada como erro. Se der certo, `forgive` apaga o que ela e as anteriores somaram. */
export type Attempt = { lockMinutes: number; ids: string[] };

/**
 * Conta a tentativa ANTES de conferir a senha e só então olha o limite. Conferir primeiro deixaria
 * muitas tentativas simultâneas passarem juntas, todas vendo o contador ainda baixo.
 */
async function reserve(limits: Limit[], now = new Date()): Promise<Attempt> {
  const rows = limits.map((l) => ({ id: randomUUID(), key: l.key, success: false, createdAt: now }));
  const ids = rows.map((r) => r.id);
  await db.insert(t).values(rows);
  const oldest = new Date(now.getTime() - Math.max(...limits.map((l) => l.windowMinutes)) * 60_000);
  const recent = await db
    .select({ key: t.key, createdAt: t.createdAt })
    .from(t)
    .where(and(inArray(t.key, limits.map((l) => l.key)), eq(t.success, false), gte(t.createdAt, oldest)));
  // Até `max` tentativas passam; a seguinte (max + 1) é a primeira recusada.
  const lockMinutes = Math.max(
    ...limits.map((l) => {
      const since = now.getTime() - l.windowMinutes * 60_000;
      const mine = recent.filter((r) => r.key === l.key && r.createdAt.getTime() >= since).map((r) => r.createdAt);
      if (mine.length <= l.max) return 0;
      // A tentativa recusada não conta para o prazo, senão insistir prolongaria o bloqueio.
      return Math.max(1, lockedFor(mine.sort((a, b) => a.getTime() - b.getTime()).slice(0, -1), l.max, now, l.windowMinutes));
    }),
  );
  if (lockMinutes > 0) await db.delete(t).where(inArray(t.id, ids));
  // Limpeza barata: apaga o que tem mais de 1 dia.
  await db.delete(t).where(lt(t.createdAt, sql`now() - interval '1 day'`));
  return { lockMinutes, ids };
}

const pairKey = (email: string, ip: string) => `email+ip:${email}|${ip}`;

export function reserveLogin(email: string, ip: string, now?: Date): Promise<Attempt> {
  const { windowMinutes, maxPerEmail, maxPerEmailAnywhere, maxPerIp } = LOGIN_LIMITS;
  return reserve(
    [
      { key: pairKey(email, ip), max: maxPerEmail, windowMinutes },
      { key: `email:${email}`, max: maxPerEmailAnywhere, windowMinutes },
      { key: `ip:${ip}`, max: maxPerIp, windowMinutes },
    ],
    now,
  );
}

/** Entrou: zera os erros daquele e-mail neste endereço e tira esta tentativa das outras contagens. */
export async function loginSucceeded(email: string, ip: string, attempt: Attempt) {
  await db.delete(t).where(inArray(t.id, attempt.ids));
  await db.delete(t).where(eq(t.key, pairKey(email, ip)));
}

/** Conferência da senha atual por quem já está logado (celular esquecido no balcão, sessão roubada). */
export function reservePasswordCheck(userId: string): Promise<Attempt> {
  return reserve([{ key: `senha:${userId}`, max: LOGIN_LIMITS.maxPerEmail, windowMinutes: LOGIN_LIMITS.windowMinutes }]);
}

export async function forgive(attempt: Attempt) {
  await db.delete(t).where(inArray(t.id, attempt.ids));
}

/** Contas novas por endereço: todo pedido conta, dê certo ou não. */
export function reserveSignup(ip: string): Promise<Attempt> {
  return reserve([{ key: `cadastro:${ip}`, max: signupLimit(), windowMinutes: 60 }]);
}

export function lockMessage(minutes: number, what = "Muitas tentativas erradas") {
  return `${what}. Tente de novo em ${minutes} minuto${minutes > 1 ? "s" : ""}.`;
}
