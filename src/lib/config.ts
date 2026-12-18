import { companyTerms, hasModule, SEGMENT_PROFILES, type Segment } from "./segments";

/** Nome provisório do produto — troque aqui quando tiver a marca definida. */
export const APP_NAME = "Gestão Fácil";

export type { Segment };

type NavItem = { href: string; label: string };
type CompanyLike = Parameters<typeof companyTerms>[0];
type Role = "owner" | "admin" | "staff";

/** Contas a pagar/receber, relatórios e configurações ficam escondidos para funcionário. */
export function canSeeFinance(role: string): boolean {
  return role !== "staff";
}

/**
 * Menu da empresa: só os módulos ligados, na ordem que faz sentido para o segmento
 * (agenda primeiro em quem trabalha com hora marcada) e com os termos da empresa.
 */
export function navFor(company: CompanyLike, role: Role = "owner"): NavItem[] {
  const t = companyTerms(company);
  const has = (m: Parameters<typeof hasModule>[1]) => hasModule(company, m);
  const painel = { href: "/painel", label: "Painel" };
  const pdv = { href: "/pdv", label: t.pdv };
  const vendas = { href: "/vendas", label: "Vendas" };
  const caixa = { href: "/caixa", label: "Abrir/fechar caixa" };
  const clientes = { href: "/clientes", label: t.clientes };
  const produtos = has("produtos") ? { href: "/produtos", label: t.produtos } : null;
  const servicos = has("servicos") ? { href: "/servicos", label: t.servicos } : null;
  const agenda = has("agenda") ? { href: "/agenda", label: t.agenda } : null;
  const profissionais = has("agenda") ? { href: "/profissionais", label: t.profissionais } : null;

  const producao = has("producao") ? { href: "/producao", label: "Produção" } : null;

  const items = agenda
    ? [painel, agenda, pdv, vendas, caixa, servicos, profissionais, clientes, produtos, producao]
    : [painel, pdv, vendas, caixa, produtos, producao, clientes, servicos];
  if (role !== "staff") {
    // Estoque (inventário e ajustes) e compras mexem em custo e em contas a pagar: só dono/admin.
    if (has("produtos")) items.push({ href: "/estoque", label: "Estoque" });
    if (has("compras")) {
      items.push({ href: "/compras", label: "Compras" });
      items.push({ href: "/fornecedores", label: "Fornecedores" });
    }
    if (has("financeiro")) items.push({ href: "/financeiro", label: "Financeiro" });
    if (has("relatorios")) items.push({ href: "/relatorios", label: "Relatórios" });
    items.push({ href: "/configuracoes", label: "Configurações" });
  }
  return items.filter((i): i is NavItem => i !== null);
}

export function segmentTip(segment: Segment): string {
  return SEGMENT_PROFILES[segment].tip;
}
