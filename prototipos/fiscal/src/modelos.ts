// Modelos de domínio do ERP, independentes do provedor fiscal.
// O ERP só conhece estes tipos; cada provedor traduz para o JSON da sua API.
// Valores monetários em centavos (inteiros) para evitar erro de ponto flutuante.

export type Ambiente = "homologacao" | "producao";
export type StatusDocumento = "processando" | "autorizado" | "rejeitado" | "cancelado" | "erro";

// Códigos tPag da NF-e/NFC-e
export const FormaPagamento = {
  dinheiro: "01",
  cartaoCredito: "03",
  cartaoDebito: "04",
  pix: "17",
  outros: "99",
} as const;
export type FormaPagamento = (typeof FormaPagamento)[keyof typeof FormaPagamento];

export interface Emitente {
  cnpj: string;
  inscricaoMunicipal?: string;
  codigoMunicipioIbge?: string; // ex.: "3550308" (São Paulo)
  /** NFS-e nacional (opSimpNac): 1 não optante, 2 MEI, 3 ME/EPP */
  opcaoSimplesNacional?: 1 | 2 | 3;
}

export interface ItemVenda {
  codigo: string;
  descricao: string;
  ncm: string;
  quantidade: number; // ex.: 0.5 (kg)
  unidade: string;
  valorUnitarioCentavos: number;
  cfop?: string; // padrão 5102
  /** CSOSN 102 = Simples Nacional sem crédito (caso comum) */
  icmsSituacaoTributaria?: string;
  icmsOrigem?: number;
}

export interface Pagamento {
  forma: FormaPagamento;
  valorCentavos: number;
}

/** Venda de balcão (ex.: padaria) que vira NFC-e. */
export interface Venda {
  referencia: string; // id único da venda no ERP (idempotência no provedor)
  emitente: Emitente;
  itens: ItemVenda[];
  pagamentos: Pagamento[];
  cpfConsumidor?: string;
  nomeConsumidor?: string;
  descontoCentavos?: number;
  dataEmissao?: Date;
}

export interface Tomador {
  nome: string;
  cpf?: string;
  cnpj?: string;
  email?: string;
}

/** Atendimento (ex.: corte no salão) que vira NFS-e no padrão nacional. */
export interface Servico {
  referencia: string;
  emitente: Emitente;
  tomador?: Tomador;
  descricao: string;
  valorCentavos: number;
  /** cTribNac (LC 116). Ex.: "060101" item 6.01. CONFIRMAR com o contador. */
  codigoTributacaoNacional: string;
  codigoNbs?: string;
  codigoTributacaoMunicipal?: string;
  dataCompetencia?: string; // AAAA-MM-DD
  dataEmissao?: Date;
}

export interface ResultadoEmissao {
  referencia: string;
  status: StatusDocumento;
  numero?: string;
  chave?: string;
  urlDanfe?: string;
  urlXml?: string;
  mensagem?: string;
  bruto: unknown;
}

export const totalItem = (i: ItemVenda): number => Math.round(i.quantidade * i.valorUnitarioCentavos);
export const totalProdutos = (v: Venda): number => v.itens.reduce((s, i) => s + totalItem(i), 0);
export const totalVenda = (v: Venda): number => totalProdutos(v) - (v.descontoCentavos ?? 0);
