/**
 * Adaptação por tipo de negócio (segmento).
 *
 * Tudo que muda entre padaria, salão, barbearia e loja mora aqui, em dados:
 * - quais módulos vêm ligados;
 * - os nomes usados nas telas (termos), que a empresa ainda pode trocar;
 * - as categorias iniciais de produtos, serviços e contas;
 * - os dados de exemplo que o cadastro inicial pode criar.
 *
 * Para atender um novo tipo de negócio, acrescente um perfil em SEGMENT_PROFILES
 * (e o valor no enum `segment` do banco). Arquivo sem dependências de servidor:
 * é usado em páginas, ações e testes.
 */

export const SEGMENT_VALUES = ["padaria", "salao", "barbearia", "comercio", "outro"] as const;
export type Segment = (typeof SEGMENT_VALUES)[number];

/* ------------------------------- módulos ------------------------------- */

export const MODULE_KEYS = ["produtos", "servicos", "agenda", "financeiro", "relatorios"] as const;
export type ModuleKey = (typeof MODULE_KEYS)[number];

/** Vendas (PDV), caixa, clientes e painel estão sempre ligados: são o núcleo do sistema. */
export const MODULES: { key: ModuleKey; label: string; description: string; requires?: ModuleKey[] }[] = [
  { key: "produtos", label: "Produtos e estoque", description: "Cadastro de produtos, baixa de estoque nas vendas e aviso de estoque mínimo." },
  { key: "servicos", label: "Serviços", description: "Cadastro de serviços com preço e duração, cobrados no PDV." },
  {
    key: "agenda",
    label: "Agenda e profissionais",
    description: "Horários marcados por profissional, expediente, faltas e cobrança do atendimento.",
    requires: ["servicos"],
  },
  { key: "financeiro", label: "Financeiro", description: "Contas a pagar e a receber e fluxo de caixa." },
  { key: "relatorios", label: "Relatórios", description: "Faturamento por dia, produto, serviço, profissional e forma de pagamento." },
];

/** Normaliza uma lista de módulos: ignora chaves desconhecidas e liga as dependências. */
export function normalizeModules(keys: readonly string[]): ModuleKey[] {
  const set = new Set(keys.filter((k): k is ModuleKey => (MODULE_KEYS as readonly string[]).includes(k)));
  for (const m of MODULES) {
    if (set.has(m.key)) for (const r of m.requires ?? []) set.add(r);
  }
  return MODULE_KEYS.filter((k) => set.has(k));
}

type CompanyLike = { segment: Segment; modules?: string[] | null; terms?: Record<string, string> | null };

/** Módulos ligados da empresa (nulo no banco = padrão do segmento). */
export function companyModules(company: CompanyLike): ModuleKey[] {
  return company.modules ? normalizeModules(company.modules) : SEGMENT_PROFILES[company.segment].modules;
}

export function hasModule(company: CompanyLike, key: ModuleKey): boolean {
  return companyModules(company).includes(key);
}

/* -------------------------------- termos ------------------------------- */

export type Terms = {
  cliente: string;
  clientes: string;
  profissional: string;
  profissionais: string;
  servico: string;
  servicos: string;
  produtos: string;
  agendamento: string;
  agenda: string;
  /** Item de menu do ponto de venda. */
  pdv: string;
};

export const TERM_FIELDS: { key: keyof Terms; label: string }[] = [
  { key: "cliente", label: "Cliente (singular)" },
  { key: "clientes", label: "Clientes (plural)" },
  { key: "profissional", label: "Profissional (singular)" },
  { key: "profissionais", label: "Profissionais (plural)" },
  { key: "servico", label: "Serviço (singular)" },
  { key: "servicos", label: "Serviços (plural)" },
  { key: "produtos", label: "Produtos (menu)" },
  { key: "agendamento", label: "Agendamento (singular)" },
  { key: "agenda", label: "Agenda (menu)" },
  { key: "pdv", label: "Ponto de venda (menu)" },
];

const BASE_TERMS: Terms = {
  cliente: "Cliente",
  clientes: "Clientes",
  profissional: "Profissional",
  profissionais: "Profissionais",
  servico: "Serviço",
  servicos: "Serviços",
  produtos: "Produtos",
  agendamento: "Agendamento",
  agenda: "Agenda",
  pdv: "PDV (vender)",
};

/** Termos da empresa: os do segmento com as trocas que ela fez por cima. */
export function companyTerms(company: CompanyLike): Terms {
  const out = { ...SEGMENT_PROFILES[company.segment].terms };
  for (const f of TERM_FIELDS) {
    const v = company.terms?.[f.key]?.trim();
    if (v) out[f.key] = v.slice(0, 40);
  }
  return out;
}

/** Guarda só os termos que diferem do padrão do segmento (o resto segue o segmento se ele mudar). */
export function termOverrides(segment: Segment, input: Record<string, string | undefined>): Record<string, string> | null {
  const base = SEGMENT_PROFILES[segment].terms;
  const out: Record<string, string> = {};
  for (const f of TERM_FIELDS) {
    const v = input[f.key]?.trim().slice(0, 40);
    if (v && v !== base[f.key]) out[f.key] = v;
  }
  return Object.keys(out).length ? out : null;
}

/* ------------------------------- perfis -------------------------------- */

export type SampleProduct = {
  name: string;
  unit: string;
  priceCents: number;
  costCents: number;
  stockQty: string;
  minStock: string;
  category: string;
};
export type SampleService = { name: string; priceCents: number; durationMin: number; category: string };

export type SegmentProfile = {
  label: string;
  /** Uma frase para o cartão de escolha do cadastro inicial. */
  pitch: string;
  modules: ModuleKey[];
  terms: Terms;
  categories: { produto: string[]; servico: string[]; pagar: string[]; receber: string[] };
  sample: {
    products: SampleProduct[];
    services: SampleService[];
    /** Profissionais de exemplo; ganham expediente de terça a sábado, 9h às 19h com almoço. */
    professionals: string[];
  };
  tip: string;
};

const PAGAR_BASE = [
  "Aluguel",
  "Água, luz e internet",
  "Fornecedores / mercadorias",
  "Salários e comissões",
  "Impostos (DAS/MEI)",
  "Taxas de cartão",
  "Manutenção",
  "Marketing",
  "Outras despesas",
];
const RECEBER_BASE = ["Venda a prazo (fiado)", "Outras receitas"];

const p = (
  name: string,
  unit: string,
  price: number,
  cost: number,
  stock: number,
  min: number,
  category: string,
): SampleProduct => ({
  name,
  unit,
  priceCents: Math.round(price * 100),
  costCents: Math.round(cost * 100),
  stockQty: stock.toFixed(3),
  minStock: min.toFixed(3),
  category,
});
const s = (name: string, price: number, durationMin: number, category: string): SampleService => ({
  name,
  priceCents: Math.round(price * 100),
  durationMin,
  category,
});

export const SEGMENT_PROFILES: Record<Segment, SegmentProfile> = {
  padaria: {
    label: "Padaria / confeitaria",
    pitch: "Venda rápida no balcão, pão por quilo, estoque e encomendas.",
    modules: ["produtos", "financeiro", "relatorios"],
    terms: { ...BASE_TERMS, produtos: "Produtos e estoque", pdv: "Vender (balcão)" },
    categories: {
      produto: ["Pães", "Bolos e doces", "Salgados", "Bebidas", "Frios e laticínios", "Mercearia"],
      servico: ["Encomendas"],
      pagar: ["Farinha e insumos", "Gás", ...PAGAR_BASE],
      receber: [...RECEBER_BASE, "Encomenda", "Venda para empresas"],
    },
    sample: {
      products: [
        p("Pão francês", "KG", 16.9, 7, 20, 5, "Pães"),
        p("Pão de forma caseiro", "UN", 12, 5, 10, 3, "Pães"),
        p("Bolo de cenoura com chocolate", "UN", 35, 14, 4, 1, "Bolos e doces"),
        p("Sonho", "UN", 6.5, 2.2, 20, 5, "Bolos e doces"),
        p("Coxinha", "UN", 7, 2.5, 30, 10, "Salgados"),
        p("Café coado (copo)", "UN", 4.5, 1, 0, 0, "Bebidas"),
        p("Refrigerante lata 350 ml", "UN", 6, 3.2, 48, 12, "Bebidas"),
        p("Queijo muçarela", "KG", 49.9, 32, 3, 1, "Frios e laticínios"),
      ],
      services: [],
      professionals: [],
    },
    tip: "Confira os produtos de exemplo (pães, bolos, salgados) e ajuste preço, unidade (UN ou KG) e estoque mínimo. Depois é só abrir o caixa e vender.",
  },
  salao: {
    label: "Salão de beleza",
    pitch: "Agenda por profissional, serviços com duração e histórico de cada cliente.",
    modules: ["servicos", "agenda", "produtos", "financeiro", "relatorios"],
    terms: { ...BASE_TERMS, pdv: "Cobrar atendimento" },
    categories: {
      produto: ["Revenda", "Uso no salão"],
      servico: ["Cabelo", "Unhas", "Estética", "Maquiagem"],
      pagar: ["Produtos de uso no salão", ...PAGAR_BASE],
      receber: [...RECEBER_BASE, "Pacote / plano"],
    },
    sample: {
      products: [
        p("Shampoo profissional 300 ml", "UN", 59.9, 28, 6, 2, "Revenda"),
        p("Esmalte", "UN", 9.9, 4, 24, 6, "Revenda"),
      ],
      services: [
        s("Corte feminino", 80, 60, "Cabelo"),
        s("Escova", 50, 45, "Cabelo"),
        s("Coloração", 180, 120, "Cabelo"),
        s("Hidratação", 90, 60, "Cabelo"),
        s("Manicure", 35, 40, "Unhas"),
        s("Pedicure", 40, 50, "Unhas"),
        s("Design de sobrancelha", 40, 30, "Estética"),
      ],
      professionals: ["Profissional exemplo"],
    },
    tip: "Confira os serviços de exemplo (preço e duração) e troque a profissional de exemplo pelas da sua equipe, com o horário de cada uma. Depois é só marcar na Agenda.",
  },
  barbearia: {
    label: "Barbearia",
    pitch: "Agenda por barbeiro, combos de corte e barba e venda de produtos.",
    modules: ["servicos", "agenda", "produtos", "financeiro", "relatorios"],
    terms: { ...BASE_TERMS, profissional: "Barbeiro", profissionais: "Barbeiros", pdv: "Cobrar atendimento" },
    categories: {
      produto: ["Revenda", "Bebidas", "Uso na barbearia"],
      servico: ["Cabelo", "Barba", "Combos", "Outros"],
      pagar: ["Produtos de uso na barbearia", ...PAGAR_BASE],
      receber: [...RECEBER_BASE, "Plano mensal"],
    },
    sample: {
      products: [
        p("Pomada modeladora", "UN", 39.9, 18, 8, 2, "Revenda"),
        p("Óleo para barba", "UN", 34.9, 15, 6, 2, "Revenda"),
        p("Cerveja long neck", "UN", 10, 4.5, 24, 6, "Bebidas"),
      ],
      services: [
        s("Corte masculino", 45, 30, "Cabelo"),
        s("Barba", 35, 30, "Barba"),
        s("Corte + barba", 70, 60, "Combos"),
        s("Pezinho", 15, 15, "Outros"),
        s("Sobrancelha", 15, 15, "Outros"),
      ],
      professionals: ["Barbeiro exemplo"],
    },
    tip: "Confira os serviços de exemplo (corte, barba, combo) e troque o barbeiro de exemplo pelos da sua equipe, com o expediente de cada um. Depois é só marcar na Agenda.",
  },
  comercio: {
    label: "Comércio / loja",
    pitch: "Produtos com código de barras, estoque e nota fiscal.",
    modules: ["produtos", "financeiro", "relatorios"],
    terms: { ...BASE_TERMS, produtos: "Produtos e estoque" },
    categories: {
      produto: ["Geral", "Promoções"],
      servico: ["Serviços"],
      pagar: PAGAR_BASE,
      receber: [...RECEBER_BASE, "Venda para empresas"],
    },
    sample: {
      products: [p("Produto exemplo", "UN", 19.9, 10, 10, 2, "Geral")],
      services: [],
      professionals: [],
    },
    tip: "Cadastre seus produtos com código de barras e NCM para vender rápido e emitir nota depois.",
  },
  outro: {
    label: "Outro tipo de negócio",
    pitch: "Comece com tudo ligado e desligue o que não usar.",
    modules: ["produtos", "servicos", "financeiro", "relatorios"],
    terms: BASE_TERMS,
    categories: { produto: ["Geral"], servico: ["Geral"], pagar: PAGAR_BASE, receber: RECEBER_BASE },
    sample: { products: [], services: [], professionals: [] },
    tip: "Comece pelos cadastros de clientes, produtos e serviços.",
  },
};

export const SEGMENT_OPTIONS = SEGMENT_VALUES.map((value) => ({ value, label: SEGMENT_PROFILES[value].label }));

/** Expediente padrão dos profissionais de exemplo: terça a sábado, 9h–12h e 13h–19h. */
export const SAMPLE_HOURS = [2, 3, 4, 5, 6].flatMap((weekday) => [
  { weekday, startMin: 9 * 60, endMin: 12 * 60 },
  { weekday, startMin: 13 * 60, endMin: 19 * 60 },
]);
