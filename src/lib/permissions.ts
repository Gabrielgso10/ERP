/**
 * Papéis e permissões. Funções puras (usadas no servidor, no menu e nos testes).
 *
 * - owner (dono): tudo, inclusive promover alguém a dono e mexer em outros donos.
 * - admin (gerente): tudo da operação e da gestão (financeiro, compras, equipe), menos mexer em donos.
 * - staff (funcionário): vende, agenda, atende clientes e registra produção. Não vê custos, financeiro,
 *   relatórios, configurações nem a equipe.
 */
export type Role = "owner" | "admin" | "staff";

export const ROLES: Role[] = ["owner", "admin", "staff"];

export const ROLE_LABELS: Record<Role, string> = {
  owner: "Dono",
  admin: "Gerente",
  staff: "Funcionário",
};

export const ROLE_DESCRIPTIONS: Record<Role, string> = {
  owner: "Acesso total, inclusive à equipe e aos outros donos.",
  admin: "Acesso total à operação, financeiro, compras, relatórios e equipe (menos donos).",
  staff: "Vende, agenda e atende. Não vê custos, financeiro, relatórios nem configurações.",
};

export function isManager(role: string): boolean {
  return role === "owner" || role === "admin";
}

export type TeamMember = { id: string; role: Role; active: boolean };

/**
 * Pode o usuário `actor` alterar (papel, senha, ativo) o usuário `target`?
 * Retorna null se pode, ou a mensagem explicando por que não.
 */
export function canManageMember(actor: { id: string; role: Role }, target: TeamMember): string | null {
  if (!isManager(actor.role)) return "Só dono ou gerente gerencia a equipe.";
  if (target.role === "owner" && actor.role !== "owner") return "Só um dono pode alterar outro dono.";
  return null;
}

/**
 * Valida uma mudança de papel/ativo considerando a equipe toda: a empresa nunca pode ficar sem
 * um dono ativo, ninguém se desativa nem rebaixa o próprio acesso por engano, e só dono cria dono.
 */
export function validateMemberChange(
  actor: { id: string; role: Role },
  team: TeamMember[],
  target: TeamMember,
  next: { role: Role; active: boolean },
): string | null {
  const base = canManageMember(actor, target);
  if (base) return base;
  if (next.role === "owner" && actor.role !== "owner") return "Só um dono pode tornar alguém dono.";
  if (target.id === actor.id) {
    if (!next.active) return "Você não pode desativar o seu próprio acesso.";
    if (next.role !== actor.role) return "Você não pode mudar o seu próprio papel. Peça a outro dono.";
  }
  const ownersAfter = team.filter((m) => {
    const role = m.id === target.id ? next.role : m.role;
    const active = m.id === target.id ? next.active : m.active;
    return role === "owner" && active;
  }).length;
  if (ownersAfter === 0) return "A empresa precisa ter pelo menos um dono ativo.";
  return null;
}

/** Regras mínimas de senha (as mesmas do cadastro). */
export function passwordProblem(password: string): string | null {
  if (password.length < 8) return "A senha precisa ter pelo menos 8 caracteres";
  if (password.length > 200) return "Senha muito longa";
  if (!/[A-Za-z]/.test(password) || !/\d/.test(password)) return "Use letras e números na senha";
  return null;
}
