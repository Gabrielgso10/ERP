import "server-only";
import { randomUUID } from "node:crypto";
import { and, eq, gte, inArray, lt, or, sql } from "drizzle-orm";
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

const devicePrefix = (userId: string) => `aparelho:${userId}|`;

/** Aparelho em que esta pessoa já entrou (ver src/server/device.ts). */
export type KnownDevice = { userId: string; deviceId: string };

/**
 * No aparelho conhecido, os erros têm contagem própria: quem erra a senha de propósito em outros
 * endereços esgota o limite do e-mail, mas não tranca a pessoa no computador dela.
 */
export function reserveLogin(email: string, ip: string, now?: Date, device?: KnownDevice | null): Promise<Attempt> {
  const { windowMinutes, maxPerEmail, maxPerEmailAnywhere, maxPerIp } = LOGIN_LIMITS;
  if (device) {
    return reserve([{ key: devicePrefix(device.userId) + device.deviceId, max: maxPerEmail, windowMinutes }], now);
  }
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
export async function loginSucceeded(email: string, ip: string, attempt: Attempt, device?: KnownDevice | null) {
  await db.delete(t).where(inArray(t.id, attempt.ids));
  await db.delete(t).where(eq(t.key, device ? devicePrefix(device.userId) + device.deviceId : pairKey(email, ip)));
}

type Person = { id: string; email: string };

/** Contagens que são só desta pessoa. A do endereço (`ip:`) fica de fora: soma erros de várias pessoas. */
function ownKeys(p: Person) {
  // starts_with e não LIKE: "_" e "%" são válidos em e-mail.
  return or(
    inArray(t.key, [`email:${p.email}`, `senha:${p.id}`]),
    sql`starts_with(${t.key}, ${pairKey(p.email, "")})`,
    sql`starts_with(${t.key}, ${devicePrefix(p.id)})`,
  );
}

/** Quem está bloqueado agora e por quantos minutos ainda. */
export async function lockedPeople(people: Person[], now = new Date()): Promise<Map<string, number>> {
  const { windowMinutes, maxPerEmail, maxPerEmailAnywhere } = LOGIN_LIMITS;
  const locked = new Map<string, number>();
  if (!people.length) return locked;
  const rows = await db
    .select({ key: t.key, createdAt: t.createdAt })
    .from(t)
    .where(and(eq(t.success, false), gte(t.createdAt, new Date(now.getTime() - windowMinutes * 60_000)), or(...people.map(ownKeys))));
  const byKey = new Map<string, Date[]>();
  for (const r of rows) byKey.set(r.key, [...(byKey.get(r.key) ?? []), r.createdAt]);
  for (const p of people) {
    for (const [key, failures] of byKey) {
      const anywhere = key === `email:${p.email}`;
      const mine = anywhere || key === `senha:${p.id}` || key.startsWith(pairKey(p.email, "")) || key.startsWith(devicePrefix(p.id));
      const minutes = mine ? lockedFor(failures, anywhere ? maxPerEmailAnywhere : maxPerEmail, now) : 0;
      if (minutes > (locked.get(p.id) ?? 0)) locked.set(p.id, minutes);
    }
  }
  return locked;
}

/** Apaga os erros desta pessoa: ela pode tentar de novo na hora, em qualquer aparelho. */
export async function unlockPerson(person: Person, tx: Pick<typeof db, "delete"> = db) {
  await tx.delete(t).where(ownKeys(person));
}

/** Uso do código de recuperação. Só por endereço: por e-mail, um estranho trancaria também esta saída. */
export function reserveRecovery(ip: string): Promise<Attempt> {
  return reserve([{ key: `recuperar:${ip}`, max: 10, windowMinutes: 60 }]);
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
