import "server-only";
import { and, desc, eq } from "drizzle-orm";
import { db, schema } from "@/db";

const t = schema.accessEvents;

/** `senha_servidor` é gravado por scripts/restaurar-senha.mjs. */
const LABELS = {
  senha_restaurada: "Senha restaurada",
  desbloqueado: "Desbloqueio",
  codigo_gerado: "Código de recuperação gerado",
  senha_recuperada: "Senha recuperada com o código",
  senha_servidor: "Senha restaurada pelo servidor",
} as const;

export type AccessEvent = keyof typeof LABELS;

export async function recordAccessEvent(
  e: { companyId: string; userId: string; actorId: string; event: AccessEvent },
  tx: Pick<typeof db, "insert"> = db,
) {
  await tx.insert(t).values(e);
}

export async function listAccessEvents(companyId: string, userId: string) {
  const rows = await db
    .select({ id: t.id, event: t.event, createdAt: t.createdAt, actor: schema.users.name })
    .from(t)
    .leftJoin(schema.users, eq(schema.users.id, t.actorId))
    .where(and(eq(t.companyId, companyId), eq(t.userId, userId)))
    .orderBy(desc(t.createdAt))
    .limit(10);
  return rows.map((r) => ({ ...r, label: LABELS[r.event as AccessEvent] ?? r.event }));
}
