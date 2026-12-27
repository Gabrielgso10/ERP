import "server-only";
import { createHash } from "node:crypto";
import { cookies } from "next/headers";
import { eq } from "drizzle-orm";
import { jwtVerify, SignJWT } from "jose";
import { db, schema } from "@/db";
import { LOGO_MAX_BYTES, sniffLogo } from "@/lib/logo";
import { getKey } from "@/lib/session";
import { themeOf, type Theme } from "@/lib/themes";

/** Nome, tema e logo que identificam a empresa nas telas. */
export type Branding = { name: string; theme: Theme; logoVersion: string | null };

export async function saveTheme(companyId: string, theme: Theme) {
  await db.update(schema.companies).set({ theme }).where(eq(schema.companies.id, companyId));
}

/** Grava a logo. Devolve a mensagem de erro, ou null se deu certo. */
export async function saveLogo(companyId: string, data: Buffer): Promise<string | null> {
  if (data.length > LOGO_MAX_BYTES) return "A imagem passou de 1 MB. Escolha uma menor.";
  const mime = sniffLogo(data);
  if (!mime) return "Envie a logo em PNG, JPG ou WebP.";
  const version = createHash("sha256").update(data).digest("hex").slice(0, 16);
  await db.transaction(async (tx) => {
    await tx
      .insert(schema.companyLogos)
      .values({ companyId, mime, data })
      .onConflictDoUpdate({ target: schema.companyLogos.companyId, set: { mime, data, updatedAt: new Date() } });
    await tx.update(schema.companies).set({ logoVersion: version }).where(eq(schema.companies.id, companyId));
  });
  return null;
}

export async function removeLogo(companyId: string) {
  await db.transaction(async (tx) => {
    await tx.delete(schema.companyLogos).where(eq(schema.companyLogos.companyId, companyId));
    await tx.update(schema.companies).set({ logoVersion: null }).where(eq(schema.companies.id, companyId));
  });
}

export async function getLogo(companyId: string) {
  const [logo] = await db.select().from(schema.companyLogos).where(eq(schema.companyLogos.companyId, companyId)).limit(1);
  return logo ?? null;
}

/*
 * Tela de entrada: ali ainda não há sessão, então o aparelho lembra a última empresa que entrou nele.
 * O cookie é assinado e só serve para mostrar nome, cores e logo; não dá acesso a nada.
 */
const BRAND_COOKIE = "erp_brand";
const BRAND_TTL_SECONDS = 60 * 60 * 24 * 365;

export async function rememberCompany(companyId: string) {
  const token = await new SignJWT({ brand: companyId })
    .setProtectedHeader({ alg: "HS256" })
    .setExpirationTime(`${BRAND_TTL_SECONDS}s`)
    .sign(getKey());
  (await cookies()).set(BRAND_COOKIE, token, {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production" && process.env.INSECURE_COOKIES !== "1",
    sameSite: "lax",
    path: "/",
    maxAge: BRAND_TTL_SECONDS,
  });
}

export async function rememberedCompanyId(): Promise<string | null> {
  const token = (await cookies()).get(BRAND_COOKIE)?.value;
  if (!token) return null;
  try {
    const { payload } = await jwtVerify(token, getKey(), { algorithms: ["HS256"] });
    return typeof payload.brand === "string" ? payload.brand : null;
  } catch {
    return null;
  }
}

export async function rememberedBranding(): Promise<Branding | null> {
  const id = await rememberedCompanyId();
  if (!id) return null;
  const c = schema.companies;
  const [row] = await db
    .select({ name: c.name, tradeName: c.tradeName, theme: c.theme, logoVersion: c.logoVersion })
    .from(c)
    .where(eq(c.id, id))
    .limit(1);
  return row ? { name: row.tradeName ?? row.name, theme: themeOf(row.theme), logoVersion: row.logoVersion } : null;
}
