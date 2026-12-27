import { SignJWT, jwtVerify } from "jose";
import { secretProblem } from "./secrets";

/**
 * Sessão em cookie httpOnly assinado (JWT HS256). Arquivo sem dependências
 * de servidor para poder ser usado também no proxy.ts.
 */
export const SESSION_COOKIE = "erp_session";
export const SESSION_TTL_SECONDS = 60 * 60 * 24 * 7; // 7 dias

export type SessionPayload = {
  userId: string;
  companyId: string;
  role: "owner" | "admin" | "staff";
  name: string;
  /** users.session_version no momento do login. Se mudar no banco, o cookie deixa de valer. */
  ver: number;
};

/** Chave que assina os cookies do sistema. */
export function getKey() {
  const secret = process.env.AUTH_SECRET;
  const problem = secretProblem("AUTH_SECRET", secret);
  if (problem) throw new Error(problem);
  return new TextEncoder().encode(secret);
}

export async function signSession(payload: SessionPayload): Promise<string> {
  return new SignJWT(payload)
    .setProtectedHeader({ alg: "HS256" })
    .setIssuedAt()
    .setExpirationTime(`${SESSION_TTL_SECONDS}s`)
    .sign(getKey());
}

export async function verifySession(token: string | undefined): Promise<SessionPayload | null> {
  if (!token) return null;
  try {
    const { payload } = await jwtVerify(token, getKey(), { algorithms: ["HS256"] });
    if (typeof payload.userId !== "string" || typeof payload.companyId !== "string") return null;
    return {
      userId: payload.userId,
      companyId: payload.companyId,
      role: payload.role as SessionPayload["role"],
      name: String(payload.name ?? ""),
      ver: typeof payload.ver === "number" ? payload.ver : 0,
    };
  } catch {
    return null;
  }
}
