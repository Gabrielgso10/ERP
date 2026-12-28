import "server-only";
import { randomUUID } from "node:crypto";
import { cookies } from "next/headers";
import { jwtVerify, SignJWT } from "jose";
import { getKey } from "@/lib/session";
import type { User } from "@/db/schema";
import type { KnownDevice } from "@/server/rate-limit";

/*
 * Aparelhos em que cada pessoa já entrou com a senha certa. O cookie é assinado e não dá acesso a
 * nada: só separa a contagem de erros (ver reserveLogin). Um computador de balcão é usado por várias
 * pessoas, por isso guarda uma lista. Vale para a versão de sessão da entrada: trocar a senha,
 * restaurar ou desativar a pessoa cancela o reconhecimento.
 */
const COOKIE = "erp_device";
const TTL_SECONDS = 60 * 60 * 24 * 90;
const AUDIENCE = "aparelho";
const MAX_PEOPLE = 10;

type Entry = { u: string; v: number };

async function read(): Promise<{ id: string; people: Entry[] } | null> {
  const token = (await cookies()).get(COOKIE)?.value;
  if (!token) return null;
  try {
    const { payload } = await jwtVerify(token, getKey(), { algorithms: ["HS256"], audience: AUDIENCE });
    return typeof payload.jti === "string" && Array.isArray(payload.people) ? { id: payload.jti, people: payload.people as Entry[] } : null;
  } catch {
    return null;
  }
}

export async function knownDevice(user: Pick<User, "id" | "sessionVersion"> | undefined): Promise<KnownDevice | null> {
  if (!user) return null;
  const device = await read();
  return device?.people.some((p) => p.u === user.id && p.v === user.sessionVersion) ? { userId: user.id, deviceId: device.id } : null;
}

export async function rememberDevice(user: Pick<User, "id" | "sessionVersion">) {
  const device = await read();
  const people = [{ u: user.id, v: user.sessionVersion }, ...(device?.people ?? []).filter((p) => p.u !== user.id)].slice(0, MAX_PEOPLE);
  const token = await new SignJWT({ people })
    .setProtectedHeader({ alg: "HS256" })
    .setAudience(AUDIENCE)
    .setJti(device?.id ?? randomUUID())
    .setExpirationTime(`${TTL_SECONDS}s`)
    .sign(getKey());
  (await cookies()).set(COOKIE, token, {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production" && process.env.INSECURE_COOKIES !== "1",
    sameSite: "lax",
    path: "/",
    maxAge: TTL_SECONDS,
  });
}
