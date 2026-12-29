/**
 * Acessos. Funções puras (usadas no servidor, no menu e nos testes).
 *
 * - owner (administrador): tudo, inclusive cadastrar outro administrador.
 * - staff: só o que estiver marcado em `users.permissions`. O sistema não traz cargos prontos: a empresa
 *   cadastra as próprias funções (tabela job_functions), que preenchem essa lista no cadastro da pessoa.
 * - admin: o antigo "gerente". Não é mais oferecido; quem já era continua com todos os acessos até
 *   alguém salvar o cadastro dele, quando vira staff com a lista completa.
 */
export type Role = "owner" | "admin" | "staff";

/** Tem todos os acessos sem depender de lista. */
function hasFullAccess(role: string): boolean {
  return role === "owner" || role === "admin";
}

export const PERMISSIONS = [
  { key: "vender", group: "Vendas", label: "Vender no PDV", hint: "Bipar ou buscar produtos, receber, emitir a nota e ver as próprias vendas das últimas 24 horas" },
  { key: "caixa", group: "Vendas", label: "Abrir e fechar o caixa", hint: "Abertura, sangria, suprimento e contagem do dinheiro" },
  { key: "cancelar_vendas", group: "Vendas", label: "Cancelar vendas", hint: "Só com o caixa da venda ainda aberto" },
  { key: "conferir_caixa", group: "Vendas", label: "Corrigir o caixa de outras pessoas", hint: "Desfazer sangria ou suprimento que outra pessoa lançou" },
  { key: "crediario", group: "Vendas", label: "Crediário", hint: "Vender parcelado fora do cartão, ver quanto cada cliente deve e receber as parcelas" },
  { key: "faturamento", group: "Vendas", label: "Ver o faturamento", hint: "Total vendido, vendas de toda a equipe e valores do fechamento de caixa" },
  { key: "clientes", group: "Atendimento", label: "Clientes", hint: "Consultar, cadastrar e alterar" },
  { key: "agenda", group: "Atendimento", label: "Agenda e profissionais", hint: "Marcar, remarcar e editar o expediente" },
  { key: "comissoes", group: "Atendimento", label: "Definir comissões", hint: "Ver e mudar a comissão no cadastro do profissional" },
  { key: "consulta", group: "Produtos e estoque", label: "Consultar produtos, serviços e preços", hint: "Sem alterar nada" },
  { key: "produtos", group: "Produtos e estoque", label: "Cadastrar e alterar produtos", hint: "Nome, código de barras, preço de venda e estoque mínimo" },
  { key: "servicos", group: "Produtos e estoque", label: "Cadastrar e alterar serviços", hint: "Nome, preço e duração" },
  { key: "estoque", group: "Produtos e estoque", label: "Controlar o estoque", hint: "Quantidades, ajustes, inventário e movimentações" },
  { key: "producao", group: "Produtos e estoque", label: "Registrar produção", hint: "Baixa os insumos e dá entrada no produto pronto" },
  { key: "ficha_tecnica", group: "Produtos e estoque", label: "Fichas técnicas", hint: "Criar e mudar as receitas usadas na produção" },
  { key: "excluir", group: "Produtos e estoque", label: "Excluir produtos, serviços e clientes", hint: "E estornar produção, só no que a pessoa já pode cadastrar ou produzir" },
  { key: "custos", group: "Produtos e estoque", label: "Ver custos e margem", hint: "Quanto o produto custa e quanto sobra" },
  { key: "compras", group: "Gestão", label: "Compras e fornecedores", hint: "Pedidos, importação de XML e entrada de mercadoria" },
  { key: "financeiro", group: "Gestão", label: "Financeiro", hint: "Contas a pagar e a receber e fluxo de caixa" },
  { key: "relatorios", group: "Gestão", label: "Relatórios", hint: "Faturamento por período e comissões" },
  { key: "notas", group: "Gestão", label: "Lista de notas fiscais", hint: "Consultar, transmitir pendentes e baixar os XMLs" },
  { key: "cancelar_notas", group: "Gestão", label: "Cancelar notas fiscais", hint: "E registrar a conferência feita na SEFAZ" },
  { key: "equipe", group: "Administração", label: "Equipe e funções", hint: "Cadastrar pessoas, restaurar senhas e desbloquear, sem passar dos próprios acessos" },
  { key: "configuracoes", group: "Administração", label: "Configurações da empresa", hint: "Dados, módulos, aparência e nota fiscal" },
] as const;

export type Permission = (typeof PERMISSIONS)[number]["key"];

const KEYS = PERMISSIONS.map((p) => p.key) as Permission[];

/** O que cada permissão precisa junto para fazer sentido (a tela mostra ou depende da outra informação). */
const REQUIRES: Partial<Record<Permission, Permission[]>> = {
  cancelar_vendas: ["vender"],
  produtos: ["consulta"],
  servicos: ["consulta"],
  estoque: ["consulta"],
  compras: ["consulta", "custos"],
  financeiro: ["faturamento"],
  relatorios: ["faturamento"],
  notas: ["faturamento"],
  conferir_caixa: ["caixa"],
  comissoes: ["agenda"],
  ficha_tecnica: ["consulta", "custos", "producao"],
  cancelar_notas: ["faturamento", "notas"],
};

/** Descarta o que não existe, completa as dependências e devolve na ordem do cadastro. */
export function normalizePermissions(input: readonly string[]): Permission[] {
  const set = new Set(KEYS.filter((k) => input.includes(k)));
  for (const k of [...set]) for (const r of REQUIRES[k] ?? []) set.add(r);
  return KEYS.filter((k) => set.has(k));
}

/** Marca ou desmarca na tela: marcar traz as dependências, desmarcar tira quem dependia. */
export function togglePermission(current: readonly Permission[], key: Permission, on: boolean): Permission[] {
  if (on) return normalizePermissions([...current, key]);
  return current.filter((k) => k !== key && !REQUIRES[k]?.includes(key));
}

/**
 * Funcionário cadastrado antes das permissões por pessoa (`permissions` nulo): continua exatamente com
 * o acesso que tinha, até alguém salvar outra escolha.
 */
export const LEGACY_STAFF_PERMISSIONS: Permission[] = ["vender", "caixa", "faturamento", "clientes", "agenda", "consulta", "producao"];

export type Access = { role: Role; permissions?: readonly string[] | null };

export function staffPermissions(permissions: readonly string[] | null | undefined): Permission[] {
  return permissions ? normalizePermissions(permissions) : LEGACY_STAFF_PERMISSIONS;
}

/** Tudo o que a pessoa acessa hoje, qualquer que seja o papel. */
export function effectivePermissions(who: Access): Permission[] {
  return hasFullAccess(who.role) ? [...KEYS] : staffPermissions(who.permissions);
}

/** A pessoa pode fazer isso? */
export function can(who: Access, permission: Permission): boolean {
  if (hasFullAccess(who.role)) return true;
  return who.role === "staff" && staffPermissions(who.permissions).includes(permission);
}

/**
 * Vê também insumos e produtos inativos? Quem só consulta preços (caixa) recebe apenas o que está à venda;
 * insumo interessa a quem cadastra, conta, compra ou produz.
 */
export function canSeeAllProducts(who: Access): boolean {
  return (["produtos", "estoque", "producao", "compras", "custos"] as const).some((p) => can(who, p));
}

/**
 * Emitir, reenviar ou pôr em contingência uma nota tem consequência fiscal: "Ver o faturamento" só lê.
 * Vale junto com o alcance da venda (saleScope).
 */
export function canOperateFiscal(who: Access): boolean {
  return can(who, "vender") || can(who, "notas");
}

/** Abre a tela de vendas (todas com `faturamento`; só as próprias sem ele). */
export function canOpenSales(who: Access): boolean {
  return can(who, "vender") || can(who, "faturamento");
}

/** Quem distribui acessos nunca passa do que tem: todos estes estão entre os da pessoa? */
export function covers(who: Access, permissions: readonly Permission[]): boolean {
  return permissions.every((p) => can(who, p));
}

export function samePermissions(a: readonly string[], b: readonly string[]): boolean {
  return normalizePermissions(a).join() === normalizePermissions(b).join();
}

/** Nome do acesso para mostrar na tela: "Administrador", a função da pessoa ou "Sem função". */
export function accessLabel(who: { role: Role; functionName?: string | null }): string {
  if (who.role === "owner") return "Administrador";
  return who.functionName ?? (who.role === "admin" ? "Todos os acessos" : "Sem função");
}

/** A pessoa está em uma função, mas com acessos diferentes dos dela? */
export function differsFromFunction(who: Access & { functionPermissions?: string[] | null }): boolean {
  return Boolean(who.functionPermissions) && !samePermissions(effectivePermissions(who), who.functionPermissions!);
}

export type TeamMember = Access & { id: string; active: boolean };
type Actor = Access & { id: string };

/**
 * Pode `actor` alterar o acesso, a senha ou o bloqueio de `target`? Retorna null se pode, ou o motivo.
 * Quem não é administrador só mexe em quem não tem mais acesso do que ele: restaurar a senha de alguém
 * é o mesmo que poder entrar com os acessos dessa pessoa.
 */
export function canManageMember(actor: Actor, target: TeamMember): string | null {
  if (actor.role === "owner") return null;
  if (!can(actor, "equipe")) return "Seu acesso não permite gerenciar a equipe.";
  if (target.role === "owner") return "Só um administrador pode alterar outro administrador.";
  if (!covers(actor, effectivePermissions(target))) return "Esta pessoa tem acessos que você não tem. Só o administrador pode alterar.";
  return null;
}

/**
 * Valida a mudança de acesso considerando a equipe toda: a empresa nunca fica sem administrador ativo,
 * ninguém muda o próprio acesso e ninguém concede o que não tem.
 */
export function validateMemberChange(actor: Actor, team: TeamMember[], target: TeamMember, next: Access & { active: boolean }): string | null {
  const base = canManageMember(actor, target);
  if (base) return base;
  if (next.role === "owner" && actor.role !== "owner") return "Só um administrador pode cadastrar outro administrador.";
  if (!covers(actor, effectivePermissions(next))) return BEYOND_OWN_ACCESS;
  if (target.id === actor.id) {
    if (!next.active) return "Você não pode desativar o seu próprio acesso.";
    if (next.role !== actor.role || !samePermissions(effectivePermissions(next), effectivePermissions(actor))) {
      return "Você não pode mudar o seu próprio acesso. Peça a outro administrador.";
    }
  }
  const ownersAfter = team.filter((m) => {
    const after = m.id === target.id ? next : m;
    return after.role === "owner" && after.active;
  }).length;
  if (ownersAfter === 0) return "A empresa precisa ter pelo menos um administrador ativo.";
  return null;
}

export const BEYOND_OWN_ACCESS = "Você só pode dar acessos que você também tem.";

export type JobFunction = { id: string; name: string; permissions: Permission[] };

/** Pode `actor` alterar ou excluir esta função? A própria função fica de fora: seria mudar o próprio acesso. */
export function canManageFunction(actor: Access & { functionId?: string | null }, fn: JobFunction): string | null {
  if (actor.role === "owner") return null;
  if (!can(actor, "equipe")) return "Seu acesso não permite gerenciar funções.";
  if (actor.functionId === fn.id) return "Só o administrador altera a sua própria função.";
  if (!covers(actor, fn.permissions)) return "Esta função tem acessos que você não tem. Só o administrador pode alterar.";
  return null;
}

/** Palavras que, seguidas de uma data ou sequência, são as primeiras senhas que alguém tenta. */
const COMMON_WORDS = new Set(
  ("senha senhas minhasenha password passw qwerty asdfgh abc abcd admin administrador mudar teste brasil deus deusefiel jesus amor teamo " +
    "flamengo corinthians palmeiras saopaulo santos vasco gremio cruzeiro padaria salao barbearia loja caixa gerente").split(" "),
);

function isCommonPassword(password: string): boolean {
  const bare = password
    .toLowerCase()
    .normalize("NFD")
    .replace(/[^a-z0-9]/g, "");
  const [, word, digits] = bare.match(/^(.*?)(\d*)$/)!;
  if (COMMON_WORDS.has(word)) return digits.length <= 4 || "01234567890123456789".includes(digits) || /^(\d+)\1+$/.test(digits);
  return /^(1234567?8?9?0?[a-z]{1,3}|1q2w3e4r(5t)?|a1b2c3d4)$/.test(bare);
}

/** Política de senha em uma frase, igual em todas as telas que criam senha. */
export const PASSWORD_RULES = "Mínimo 8 caracteres, com letras e números. Não use seu nome, seu e-mail nem o nome da empresa.";

/** De quem é a senha: esses dados são públicos e não podem fazer parte dela. */
export type PasswordOwner = { name: string; email: string; company: string };

const plain = (text: string) => text.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "");

function usesOwnData(password: string, { name, email, company }: PasswordOwner): boolean {
  const bare = plain(password).replace(/[^a-z0-9]/g, "");
  // Pedaços curtos ("ana", "da") aparecem por acaso em senhas boas.
  return plain(`${name} ${email.split("@")[0]} ${company}`)
    .split(/[^a-z0-9]+/)
    .some((part) => part.length >= 4 && bare.includes(part));
}

/** Política de senha. Sem `owner`, confere só o que não depende da pessoa. */
export function passwordProblem(password: string, owner?: PasswordOwner): string | null {
  if (password.length < 8) return "A senha precisa ter pelo menos 8 caracteres";
  if (password.length > 200) return "Senha muito longa";
  if (!/[A-Za-z]/.test(password) || !/\d/.test(password)) return "Use letras e números na senha";
  if (isCommonPassword(password)) return "Essa senha é muito fácil de adivinhar. Escolha outra";
  if (owner && usesOwnData(password, owner)) return "Não use nome, e-mail nem o nome da empresa na senha";
  return null;
}
