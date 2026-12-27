import "server-only";
import { and, asc, desc, eq, inArray, sql } from "drizzle-orm";
import { db, schema } from "@/db";
import { can, covers, effectivePermissions, type Access } from "@/lib/permissions";

const u = schema.users;

export async function listTeam(companyId: string) {
  return db
    .select({
      id: u.id,
      name: u.name,
      email: u.email,
      role: u.role,
      permissions: u.permissions,
      functionId: u.functionId,
      functionName: schema.jobFunctions.name,
      functionPermissions: schema.jobFunctions.permissions,
      active: u.active,
      mustChangePassword: u.mustChangePassword,
      lastLoginAt: u.lastLoginAt,
      hasRecoveryCode: sql<boolean>`${u.recoveryCodeHash} is not null`,
      createdAt: u.createdAt,
    })
    .from(u)
    .leftJoin(schema.jobFunctions, eq(schema.jobFunctions.id, u.functionId))
    .where(eq(u.companyId, companyId))
    .orderBy(asc(u.name));
}

type Tx = Parameters<Parameters<typeof db.transaction>[0]>[0];

/**
 * Trava as pessoas da empresa até o fim da transação e devolve como estão agora, com quem está agindo.
 * Toda mudança de acesso, senha ou função começa por aqui: duas ao mesmo tempo entram em fila, e a segunda
 * confere as regras sobre o que a primeira gravou. `actor` nulo = perdeu o acesso à equipe nesse meio-tempo.
 * "no key update" não segura quem só está registrando vendas.
 */
export async function lockTeam(tx: Tx, session: { companyId: string; userId: string }) {
  const team = await tx
    .select({ id: u.id, name: u.name, email: u.email, role: u.role, permissions: u.permissions, functionId: u.functionId, active: u.active, mustChangePassword: u.mustChangePassword })
    .from(u)
    .where(eq(u.companyId, session.companyId))
    .orderBy(asc(u.id))
    .for("no key update");
  const me = team.find((m) => m.id === session.userId);
  return { team, actor: me?.active && can(me, "equipe") ? me : null };
}

type LockedMember = Awaited<ReturnType<typeof lockTeam>>["team"][number];

/**
 * Quem definiu a senha provisória pode entrar com ela até a pessoa criar a própria. Por isso a pessoa não ganha,
 * nesse intervalo, um acesso que quem definiu a senha não tem. Retorna o motivo da recusa, ou null.
 */
export async function provisionalPasswordProblem(tx: Tx, team: LockedMember[], target: LockedMember, next: Access): Promise<string | null> {
  const promoted = next.role === "owner" && target.role !== "owner";
  if (!target.mustChangePassword || (!promoted && covers(target, effectivePermissions(next)))) return null;
  const e = schema.accessEvents;
  const [last] = await tx
    .select({ actorId: e.actorId })
    .from(e)
    .where(and(eq(e.userId, target.id), inArray(e.event, ["acesso_criado", "senha_restaurada", "senha_servidor"])))
    .orderBy(desc(e.createdAt))
    .limit(1);
  const setter = team.find((m) => m.id === last?.actorId);
  // Sem registro de quem definiu: só importa para virar administrador.
  const safe = setter ? setter.role === "owner" || (!promoted && covers(setter, effectivePermissions(next))) : !promoted;
  return safe ? null : `${target.name} ainda usa uma senha provisória que outra pessoa conhece. Defina você uma nova senha provisória ou espere a pessoa criar a dela.`;
}

export const NO_TEAM_ACCESS = "Seu acesso não permite gerenciar a equipe.";

export type TeamRow = Awaited<ReturnType<typeof listTeam>>[number];
