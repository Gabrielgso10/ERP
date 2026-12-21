import { companyTerms, hasModule, SEGMENT_PROFILES, type Segment } from "./segments";

/** Nome provisório do produto — troque aqui quando tiver a marca definida. */
export const APP_NAME = "Gestão Fácil";

export type { Segment };

export type NavGroup = "dia" | "cadastros" | "estoque" | "gestao";
export type NavItem = { href: string; label: string; group: NavGroup };
type CompanyLike = Parameters<typeof companyTerms>[0];
type Role = "owner" | "admin" | "staff";

export const NAV_GROUP_LABELS: Record<NavGroup, string> = {
  dia: "Dia a dia",
  cadastros: "Cadastros",
  estoque: "Estoque e compras",
  gestao: "Gestão",
};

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
  const item = (href: string, label: string, group: NavGroup): NavItem => ({ href, label, group });
  const manager = role !== "staff";

  const painel = item("/painel", "Painel", "dia");
  const agenda = has("agenda") ? item("/agenda", t.agenda, "dia") : null;
  const pdv = item("/pdv", t.pdv, "dia");
  const vendas = item("/vendas", "Vendas", "dia");
  const caixa = item("/caixa", "Abrir/fechar caixa", "dia");

  const clientes = item("/clientes", t.clientes, "cadastros");
  const produtos = has("produtos") ? item("/produtos", t.produtos, "cadastros") : null;
  const servicos = has("servicos") ? item("/servicos", t.servicos, "cadastros") : null;
  const profissionais = has("agenda") ? item("/profissionais", t.profissionais, "cadastros") : null;
  const cadastros = agenda ? [servicos, profissionais, clientes, produtos] : [produtos, clientes, servicos];

  const producao = has("producao") ? item("/producao", "Produção", "estoque") : null;
  const estoque = manager && has("produtos") ? item("/estoque", "Estoque", "estoque") : null;
  const compras = manager && has("compras") ? item("/compras", "Compras", "estoque") : null;
  const fornecedores = manager && has("compras") ? item("/fornecedores", "Fornecedores", "estoque") : null;

  const gestao = manager
    ? [
        has("financeiro") ? item("/financeiro", "Financeiro", "gestao") : null,
        has("relatorios") ? item("/relatorios", "Relatórios", "gestao") : null,
        item("/notas", "Notas fiscais", "gestao"),
        item("/equipe", "Equipe", "gestao"),
        item("/configuracoes", "Configurações", "gestao"),
      ]
    : [];

  return [painel, agenda, pdv, vendas, caixa, ...cadastros, producao, estoque, compras, fornecedores, ...gestao].filter(
    (i): i is NavItem => i !== null,
  );
}

/** Agrupa o menu por seção, mantendo a ordem. */
export function groupNav(items: NavItem[]): { group: NavGroup; label: string; items: NavItem[] }[] {
  const out: { group: NavGroup; label: string; items: NavItem[] }[] = [];
  for (const i of items) {
    let g = out.find((x) => x.group === i.group);
    if (!g) out.push((g = { group: i.group, label: NAV_GROUP_LABELS[i.group], items: [] }));
    g.items.push(i);
  }
  return out;
}

export function segmentTip(segment: Segment): string {
  return SEGMENT_PROFILES[segment].tip;
}
