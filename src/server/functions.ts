import "server-only";
import { and, asc, eq, inArray, sql } from "drizzle-orm";
import { db, schema } from "@/db";
import { BEYOND_OWN_ACCESS, canManageFunction, canManageMember, covers, effectivePermissions, normalizePermissions, samePermissions, type JobFunction, type Permission } from "@/lib/permissions";
import { recordAccessEvent } from "@/server/access-events";
import { lockTeam, NO_TEAM_ACCESS, provisionalPasswordProblem } from "@/server/team";

type Tx = Parameters<Parameters<typeof db.transaction>[0]>[0];
type Session = { companyId: string; userId: string };

const f = schema.jobFunctions;
const u = schema.users;
const columns = { id: f.id, name: f.name, permissions: f.permissions };

export const FUNCTION_EXISTS = "Já existe uma função com este nome.";

const toFunction = (row: { id: string; name: string; permissions: string[] }): JobFunction => ({
  ...row,
  permissions: normalizePermissions(row.permissions),
});

export async function listFunctions(companyId: string): Promise<JobFunction[]> {
  const rows = await db.select(columns).from(f).where(eq(f.companyId, companyId)).orderBy(asc(sql`lower(${f.name})`));
  return rows.map(toFunction);
}

/** Lê a função e segura a linha até o fim da transação: "share" para usar, "update" para mudar. */
export async function lockFunction(tx: Tx, companyId: string, id: string, mode: "share" | "update"): Promise<JobFunction | null> {
  const [row] = await tx.select(columns).from(f).where(and(eq(f.id, id), eq(f.companyId, companyId))).for(mode);
  return row ? toFunction(row) : null;
}

/** Retorna o id, ou null se o nome já existe na empresa. */
export async function insertFunction(tx: Tx, companyId: string, name: string, permissions: Permission[]): Promise<string | null> {
  const [row] = await tx.insert(f).values({ companyId, name, permissions }).onConflictDoNothing().returning({ id: f.id });
  return row?.id ?? null;
}

/**
 * Muda a função. Com `applyToMembers`, leva os novos acessos a quem está com os acessos iguais aos da
 * função. Quem tem acessos diferentes só muda se estiver em `align`.
 */
export async function changeFunction(
  session: Session,
  id: string,
  next: { name: string; permissions: Permission[]; applyToMembers: boolean; align: string[] },
): Promise<{ ok: true; updated: number } | { ok: false; field?: "name"; message: string }> {
  return db.transaction(async (tx) => {
    const { team, actor } = await lockTeam(tx, session);
    if (!actor) return { ok: false, message: NO_TEAM_ACCESS };
    const current = await lockFunction(tx, session.companyId, id, "update");
    if (!current) return { ok: false, message: "Função não encontrada" };
    const problem = canManageFunction(actor, current) ?? (covers(actor, next.permissions) ? null : BEYOND_OWN_ACCESS);
    if (problem) return { ok: false, message: problem };
    const [same] = await tx
      .select({ id: f.id })
      .from(f)
      .where(and(eq(f.companyId, session.companyId), sql`lower(${f.name}) = lower(${next.name})`, sql`${f.id} <> ${id}`));
    if (same) return { ok: false, field: "name", message: FUNCTION_EXISTS };
    const members = team.filter((m) => {
      if (m.functionId !== id || m.role !== "staff" || samePermissions(effectivePermissions(m), next.permissions)) return false;
      const follows = samePermissions(effectivePermissions(m), current.permissions);
      return follows ? next.applyToMembers : next.align.includes(m.id);
    });
    for (const m of members) {
      const risk = canManageMember(actor, m) ?? (await provisionalPasswordProblem(tx, team, m, { role: "staff", permissions: next.permissions }));
      if (risk) return { ok: false, message: `${m.name}: ${risk}` };
    }
    await tx.update(f).set({ name: next.name, permissions: next.permissions, updatedAt: new Date() }).where(eq(f.id, id));
    const following = members.map((m) => m.id);
    if (following.length) await tx.update(u).set({ permissions: next.permissions }).where(inArray(u.id, following));
    for (const userId of following) await recordAccessEvent({ companyId: session.companyId, userId, actorId: session.userId, event: "acesso_alterado" }, tx);
    return { ok: true, updated: following.length };
  });
}

/** Exclui a função. As pessoas continuam com os acessos que têm, sem função (a chave fica nula). */
export async function removeFunction(session: Session, id: string): Promise<string | null> {
  return db.transaction(async (tx) => {
    const { actor } = await lockTeam(tx, session);
    if (!actor) return NO_TEAM_ACCESS;
    const current = await lockFunction(tx, session.companyId, id, "update");
    if (!current) return null;
    const problem = canManageFunction(actor, current);
    if (!problem) await tx.delete(f).where(eq(f.id, id));
    return problem;
  });
}
