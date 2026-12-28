import "server-only";
import { and, desc, eq, sql } from "drizzle-orm";
import { db, schema } from "@/db";

const t = schema.accessEvents;

/** `senha_servidor` é gravado por scripts/restaurar-senha.mjs. */
const LABELS = {
  acesso_criado: "Usuário cadastrado",
  acesso_alterado: "Acessos alterados",
  acesso_desativado: "Acesso desativado",
  acesso_reativado: "Acesso reativado",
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
  // Hora da gravação, não a do início da transação: quem esperou na fila da equipe fica depois de quem passou antes.
  await tx.insert(t).values({ ...e, createdAt: sql`clock_timestamp()` });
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
