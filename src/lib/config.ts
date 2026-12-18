/** Nome provisório do produto — troque aqui quando tiver a marca definida. */
export const APP_NAME = "Gestão Fácil";

export type Segment = "padaria" | "salao" | "barbearia" | "comercio" | "outro";

/** Negócios de serviço com hora marcada: mostram agenda e profissionais. */
export function hasAgenda(segment: Segment): boolean {
  return segment === "salao" || segment === "barbearia";
}

type NavItem = { href: string; label: string };

/**
 * Adaptação por tipo de negócio: a ordem do menu e os textos mudam conforme o
 * segmento. Novos segmentos/módulos entram aqui.
 */
export function navFor(segment: Segment, role: "owner" | "admin" | "staff" = "owner"): NavItem[] {
  const base = navForSegment(segment);
  if (role === "staff") return base;
  return [...base, { href: "/financeiro", label: "Financeiro" }, { href: "/relatorios", label: "Relatórios" }];
}

/** Contas a pagar/receber e relatórios de faturamento ficam escondidos para funcionário. */
export function canSeeFinance(role: string): boolean {
  return role !== "staff";
}

function navForSegment(segment: Segment): NavItem[] {
  const clientes = { href: "/clientes", label: "Clientes" };
  const produtos = { href: "/produtos", label: segment === "padaria" ? "Produtos e estoque" : "Produtos" };
  const servicos = { href: "/servicos", label: "Serviços" };
  const painel = { href: "/painel", label: "Painel" };
  const pdv = { href: "/pdv", label: segment === "salao" || segment === "barbearia" ? "Cobrar atendimento" : "PDV (vender)" };
  const vendas = { href: "/vendas", label: "Vendas" };
  const caixa = { href: "/caixa", label: "Abrir/fechar caixa" };
  if (hasAgenda(segment)) {
    const agenda = { href: "/agenda", label: "Agenda" };
    const profissionais = { href: "/profissionais", label: "Profissionais" };
    return [painel, agenda, pdv, vendas, caixa, servicos, profissionais, clientes, produtos];
  }
  return [painel, pdv, vendas, caixa, produtos, clientes, servicos];
}

export const SEGMENT_TIPS: Record<Segment, string> = {
  padaria: "Comece cadastrando seus produtos (pães, bolos, salgados) com a unidade certa (UN ou KG) e o estoque mínimo.",
  salao: "Comece cadastrando seus serviços com preço e duração e as profissionais com o horário de cada uma. Depois é só marcar na Agenda.",
  barbearia: "Comece cadastrando seus serviços (corte, barba, combo) com preço e duração e os barbeiros com o expediente. Depois é só marcar na Agenda.",
  comercio: "Comece cadastrando seus produtos com código de barras e NCM para emitir nota depois.",
  outro: "Comece pelos cadastros de clientes, produtos e serviços.",
};
