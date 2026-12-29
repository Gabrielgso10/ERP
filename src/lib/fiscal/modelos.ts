// Modelos de domínio do ERP, independentes do provedor fiscal.
// O ERP só conhece estes tipos; cada provedor traduz para o JSON da sua API.
// Valores monetários em centavos (inteiros) para evitar erro de ponto flutuante.

export type Ambiente = "homologacao" | "producao";
export type StatusDocumento = "processando" | "autorizado" | "rejeitado" | "cancelado" | "erro" | "contingencia";

// Códigos tPag da NF-e/NFC-e
export const FormaPagamento = {
  dinheiro: "01",
  cartaoCredito: "03",
  cartaoDebito: "04",
  /** Crédito da loja (private label, crediário). */
  crediario: "05",
  pix: "17",
  outros: "99",
} as const;
export type FormaPagamento = (typeof FormaPagamento)[keyof typeof FormaPagamento];

export interface Endereco {
  logradouro: string;
  numero: string;
  complemento?: string;
  bairro: string;
  municipio: string; // nome, ex.: "São Paulo"
  uf: string; // ex.: "SP"
  cep: string;
  telefone?: string;
}

export interface Emitente {
  cnpj: string;
  inscricaoMunicipal?: string;
  codigoMunicipioIbge?: string; // ex.: "3550308" (São Paulo)
  /** NFS-e nacional (opSimpNac): 1 não optante, 2 MEI, 3 ME/EPP */
  opcaoSimplesNacional?: 1 | 2 | 3;
  // Campos abaixo só são exigidos pelo emissor próprio (a Focus guarda isso no cadastro dela)
  razaoSocial?: string;
  nomeFantasia?: string;
  inscricaoEstadual?: string;
  /** CRT da NFC-e: 1 Simples Nacional, 2 SN excesso de sublimite, 3 Regime normal, 4 MEI */
  crt?: 1 | 2 | 3 | 4;
  endereco?: Endereco;
}

export interface ItemVenda {
  codigo: string;
  descricao: string;
  ncm: string;
  quantidade: number; // ex.: 0.5 (kg)
  unidade: string;
  valorUnitarioCentavos: number;
  cfop?: string; // padrão 5102
  /** CSOSN do item, preservado mesmo quando vários códigos usam o mesmo grupo XML. */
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
  cnpjConsumidor?: string;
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
  /** Protocolo de autorização da SEFAZ (emissor próprio; necessário para cancelar) */
  protocolo?: string;
  /** XML assinado (emissor próprio; guardar por 5 anos) */
  xml?: string;
  mensagem?: string;
  bruto: unknown;
}

export const totalItem = (i: ItemVenda): number => Math.round(i.quantidade * i.valorUnitarioCentavos);
export const totalProdutos = (v: Venda): number => v.itens.reduce((s, i) => s + totalItem(i), 0);
export const totalVenda = (v: Venda): number => totalProdutos(v) - (v.descontoCentavos ?? 0);
