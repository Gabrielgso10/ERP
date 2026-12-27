/**
 * Papéis e permissões. Funções puras (usadas no servidor, no menu e nos testes).
 *
 * - owner (administrador/dono): tudo, inclusive promover alguém a dono e mexer em outros donos.
 * - admin (gerente): tudo da operação e da gestão (financeiro, compras, equipe), menos mexer em donos.
 * - staff (funcionário): só o que estiver marcado em `users.permissions`. Os tipos prontos (caixa,
 *   estoquista, atendente) são apenas pontos de partida para essa lista.
 *
 * Equipe, configurações, cancelamento de nota e exclusão de cadastros são sempre do dono/gerente.
 */
export type Role = "owner" | "admin" | "staff";

export const ROLE_LABELS: Record<Role, string> = {
  owner: "Administrador (dono)",
  admin: "Gerente",
  staff: "Funcionário",
};

export function isManager(role: string): boolean {
  return role === "owner" || role === "admin";
}

export const PERMISSIONS = [
  { key: "vender", group: "Vendas", label: "Vender no PDV", hint: "Bipar ou buscar produtos, receber, emitir a nota e ver as próprias vendas das últimas 24 horas" },
  { key: "caixa", group: "Vendas", label: "Abrir e fechar o caixa", hint: "Abertura, sangria, suprimento e contagem do dinheiro" },
  { key: "cancelar_vendas", group: "Vendas", label: "Cancelar vendas", hint: "Só com o caixa da venda ainda aberto" },
  { key: "faturamento", group: "Vendas", label: "Ver o faturamento", hint: "Total vendido, vendas de toda a equipe e valores do fechamento de caixa" },
  { key: "clientes", group: "Atendimento", label: "Clientes", hint: "Consultar, cadastrar e alterar" },
  { key: "agenda", group: "Atendimento", label: "Agenda e profissionais", hint: "Marcar, remarcar e editar o expediente" },
  { key: "consulta", group: "Produtos e estoque", label: "Consultar produtos, serviços e preços", hint: "Sem alterar nada" },
  { key: "produtos", group: "Produtos e estoque", label: "Cadastrar e alterar produtos", hint: "Nome, código de barras, preço de venda e estoque mínimo" },
  { key: "servicos", group: "Produtos e estoque", label: "Cadastrar e alterar serviços", hint: "Nome, preço e duração" },
  { key: "estoque", group: "Produtos e estoque", label: "Controlar o estoque", hint: "Quantidades, ajustes, inventário e movimentações" },
  { key: "producao", group: "Produtos e estoque", label: "Registrar produção", hint: "Baixa os insumos e dá entrada no produto pronto" },
  { key: "custos", group: "Produtos e estoque", label: "Ver custos e margem", hint: "Quanto o produto custa e quanto sobra" },
  { key: "compras", group: "Gestão", label: "Compras e fornecedores", hint: "Pedidos, importação de XML e entrada de mercadoria" },
  { key: "financeiro", group: "Gestão", label: "Financeiro", hint: "Contas a pagar e a receber e fluxo de caixa" },
  { key: "relatorios", group: "Gestão", label: "Relatórios", hint: "Faturamento por período e comissões" },
  { key: "notas", group: "Gestão", label: "Lista de notas fiscais", hint: "Consultar, transmitir pendentes e baixar os XMLs" },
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

export type ProfileKey = "caixa" | "estoquista" | "atendente";

export const PROFILES: { key: ProfileKey; label: string; description: string; permissions: Permission[] }[] = [
  {
    key: "caixa",
    label: "Caixa",
    description: "Bipa os produtos, consulta preços, finaliza a venda e abre e fecha o caixa. Não vê o faturamento.",
    permissions: ["vender", "caixa", "consulta"],
  },
  {
    key: "estoquista",
    label: "Estoquista",
    description: "Cadastra produtos, ajusta quantidades e faz inventário. Não vende nem vê faturamento ou custos.",
    permissions: ["consulta", "produtos", "estoque"],
  },
  {
    key: "atendente",
    label: "Atendente",
    description: "Vende, agenda, atende clientes e vê o faturamento do dia. Não altera cadastros nem vê custos.",
    permissions: ["vender", "caixa", "faturamento", "clientes", "agenda", "consulta", "producao"],
  },
];

/**
 * Funcionário cadastrado antes das permissões por pessoa (`permissions` nulo): continua exatamente com
 * o acesso que tinha, até o dono ou o gerente salvar outra escolha. Fixo de propósito: mudar o tipo
 * pronto "Atendente" não pode mudar o acesso de quem já existe.
 */
export const LEGACY_STAFF_PERMISSIONS: Permission[] = ["vender", "caixa", "faturamento", "clientes", "agenda", "consulta", "producao"];

export type Access = { role: Role; permissions?: readonly string[] | null };

export function staffPermissions(permissions: readonly string[] | null | undefined): Permission[] {
  return permissions ? normalizePermissions(permissions) : LEGACY_STAFF_PERMISSIONS;
}

/** A pessoa pode fazer isso? Dono e gerente podem tudo. */
export function can(who: Access, permission: Permission): boolean {
  if (isManager(who.role)) return true;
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

export function profileOf(permissions: readonly string[]): ProfileKey | null {
  const mine = normalizePermissions(permissions).join();
  return PROFILES.find((p) => normalizePermissions(p.permissions).join() === mine)?.key ?? null;
}

/** Nome do tipo de acesso para mostrar na tela: "Gerente", "Caixa", "Personalizado"... */
export function accessLabel(who: Access): string {
  if (who.role !== "staff") return ROLE_LABELS[who.role];
  const key = profileOf(staffPermissions(who.permissions));
  return PROFILES.find((p) => p.key === key)?.label ?? "Personalizado";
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
    if (next.role !== actor.role) return "Você não pode mudar o seu próprio acesso. Peça a outro dono.";
  }
  const ownersAfter = team.filter((m) => {
    const role = m.id === target.id ? next.role : m.role;
    const active = m.id === target.id ? next.active : m.active;
    return role === "owner" && active;
  }).length;
  if (ownersAfter === 0) return "A empresa precisa ter pelo menos um dono ativo.";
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
