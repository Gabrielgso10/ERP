import { can, canOpenSales, type Access } from "./permissions";
import { companyTerms, hasModule, SEGMENT_PROFILES, type Segment } from "./segments";

/** Nome provisório do produto — troque aqui quando tiver a marca definida. */
export const APP_NAME = "Gestão Fácil";

export type { Segment };

export type NavGroup = "dia" | "cadastros" | "estoque" | "gestao";
export type NavItem = { href: string; label: string; group: NavGroup };
type CompanyLike = Parameters<typeof companyTerms>[0];

export const NAV_GROUP_LABELS: Record<NavGroup, string> = {
  dia: "Dia a dia",
  cadastros: "Cadastros",
  estoque: "Estoque e compras",
  gestao: "Gestão",
};

/**
 * Menu da empresa: só os módulos ligados e o que a pessoa pode abrir, na ordem que faz sentido para o segmento
 * (agenda primeiro em quem trabalha com hora marcada) e com os termos da empresa.
 */
export function navFor(company: CompanyLike, who: Access = { role: "owner" }): NavItem[] {
  const t = companyTerms(company);
  const has = (m: Parameters<typeof hasModule>[1]) => hasModule(company, m);
  const item = (href: string, label: string, group: NavGroup): NavItem => ({ href, label, group });

  const painel = item("/painel", "Painel", "dia");
  const agenda = has("agenda") && can(who, "agenda") ? item("/agenda", t.agenda, "dia") : null;
  const pdv = can(who, "vender") ? item("/pdv", t.pdv, "dia") : null;
  const vendas = canOpenSales(who) ? item("/vendas", can(who, "faturamento") ? "Vendas" : "Minhas vendas", "dia") : null;
  const caixa = can(who, "caixa") ? item("/caixa", "Abrir/fechar caixa", "dia") : null;

  const crediario = has("crediario") && can(who, "crediario") ? item("/crediario", "Crediário", "dia") : null;

  const clientes = can(who, "clientes") ? item("/clientes", t.clientes, "cadastros") : null;
  const produtos = has("produtos") && can(who, "consulta") ? item("/produtos", t.produtos, "cadastros") : null;
  const servicos = has("servicos") && can(who, "consulta") ? item("/servicos", t.servicos, "cadastros") : null;
  const profissionais = has("agenda") && can(who, "agenda") ? item("/profissionais", t.profissionais, "cadastros") : null;
  const cadastros = has("agenda") ? [servicos, profissionais, clientes, produtos] : [produtos, clientes, servicos];

  const producao = has("producao") && can(who, "producao") ? item("/producao", "Produção", "estoque") : null;
  const estoque = can(who, "estoque") && has("produtos") ? item("/estoque", "Estoque", "estoque") : null;
  const compras = can(who, "compras") && has("compras") ? item("/compras", "Compras", "estoque") : null;
  const fornecedores = can(who, "compras") && has("compras") ? item("/fornecedores", "Fornecedores", "estoque") : null;

  const gestao = [
    has("financeiro") && can(who, "financeiro") ? item("/financeiro", "Financeiro", "gestao") : null,
    has("relatorios") && can(who, "relatorios") ? item("/relatorios", "Relatórios", "gestao") : null,
    can(who, "notas") ? item("/notas", "Notas fiscais", "gestao") : null,
    can(who, "equipe") ? item("/equipe", "Equipe", "gestao") : null,
    can(who, "configuracoes") ? item("/configuracoes", "Configurações", "gestao") : null,
  ];

  return [painel, agenda, pdv, vendas, caixa, crediario, ...cadastros, producao, estoque, compras, fornecedores, ...gestao].filter(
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
