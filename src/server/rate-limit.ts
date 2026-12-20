import "server-only";
import { and, eq, gte, lt, sql } from "drizzle-orm";
import { headers } from "next/headers";
import { db, schema } from "@/db";
import { LOGIN_LIMITS, lockedFor } from "@/lib/rate-limit";

const t = schema.loginAttempts;

/** IP do cliente (o Caddy repassa em X-Forwarded-For). */
export async function clientIp(): Promise<string> {
  const h = await headers();
  return h.get("x-forwarded-for")?.split(",")[0]?.trim() || h.get("x-real-ip") || "local";
}

async function recentFailures(key: string, since: Date): Promise<Date[]> {
  const rows = await db
    .select({ createdAt: t.createdAt })
    .from(t)
    .where(and(eq(t.key, key), eq(t.success, false), gte(t.createdAt, since)));
  return rows.map((r) => r.createdAt);
}

/** Minutos de bloqueio que faltam (0 = pode tentar). Olha o e-mail e o IP. */
export async function loginLockMinutes(email: string, ip: string, now = new Date()): Promise<number> {
  const since = new Date(now.getTime() - LOGIN_LIMITS.windowMinutes * 60_000);
  const [byEmail, byIp] = await Promise.all([
    recentFailures(`email:${email}`, since),
    recentFailures(`ip:${ip}`, since),
  ]);
  return Math.max(
    lockedFor(byEmail, LOGIN_LIMITS.maxPerEmail, now),
    lockedFor(byIp, LOGIN_LIMITS.maxPerIp, now),
  );
}

export async function recordLoginAttempt(email: string, ip: string, success: boolean) {
  if (success) {
    // Login certo zera as falhas daquele e-mail.
    await db.delete(t).where(eq(t.key, `email:${email}`));
    await db.insert(t).values({ key: `ip:${ip}`, success: true });
  } else {
    await db.insert(t).values([
      { key: `email:${email}`, success: false },
      { key: `ip:${ip}`, success: false },
    ]);
  }
  // Limpeza barata: apaga o que tem mais de 1 dia.
  await db.delete(t).where(lt(t.createdAt, sql`now() - interval '1 day'`));
}
