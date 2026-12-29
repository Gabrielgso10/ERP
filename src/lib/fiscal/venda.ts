/**
 * Tradução de uma venda do ERP para os modelos fiscais (NFC-e para produtos e NFS-e para serviços).
 * Funções puras, testadas em tests/fiscal.test.ts.
 *
 * Venda mista (produto + serviço): os produtos vão numa NFC-e e os serviços numa NFS-e. O desconto
 * e os pagamentos da venda são divididos entre as duas notas proporcionalmente ao valor de cada parte.
 */
import { CSOSN_ACEITOS, grupoCsosn, CSOSN_NAO_SUPORTADO } from "./csosn";
import { normalizeCnpj, onlyDigits, isValidCnpj, isValidCpf } from "../format";
import { ratearDesconto } from "./emissor";
import {
  FormaPagamento,
  type Emitente,
  type ItemVenda,
  type Pagamento,
  type Servico,
  type Venda,
} from "./modelos";

export type FiscalEnv = "simulacao" | "homologacao" | "producao";
export type FiscalKindKey = "nfce" | "nfse";

export type FiscalConfig = {
  environment: FiscalEnv;
  legalName: string | null;
  tradeName: string | null;
  cnpj: string | null;
  stateRegistration: string | null;
  municipalRegistration: string | null;
  crt: number;
  simplesOption: number;
  cityIbge: string | null;
  street: string | null;
  number: string | null;
  complement: string | null;
  district: string | null;
  city: string | null;
  state: string | null;
  zipCode: string | null;
  phone: string | null;
  defaultCfop: string;
  defaultCsosn: string;
  defaultNcm: string | null;
  defaultServiceCode: string | null;
  cscId: number | null;
  hasCsc: boolean;
  hasCertificate: boolean;
  certValidTo: Date | null;
};

export type FiscalSaleItem = {
  kind: "product" | "service";
  code: string;
  description: string;
  unit: string;
  quantity: string | number;
  unitPriceCents: number;
  totalCents: number;
  ncm?: string | null;
  cfop?: string | null;
  csosn?: string | null;
  serviceCode?: string | null;
};

export type FiscalSale = {
  id: string;
  number: number;
  createdAt: Date;
  discountCents: number;
  totalCents: number;
  changeCents: number;
  items: FiscalSaleItem[];
  payments: { method: string; amountCents: number }[];
  customer?: { name: string; document: string | null; email: string | null } | null;
};

const PAYMENT_CODES: Record<string, Pagamento["forma"]> = {
  dinheiro: FormaPagamento.dinheiro,
  pix: FormaPagamento.pix,
  cartao_debito: FormaPagamento.cartaoDebito,
  cartao_credito: FormaPagamento.cartaoCredito,
  crediario: FormaPagamento.crediario,
  outro: FormaPagamento.outros,
};

export function emitenteFrom(c: FiscalConfig): Emitente {
  return {
    cnpj: normalizeCnpj(c.cnpj),
    razaoSocial: c.legalName ?? undefined,
    nomeFantasia: c.tradeName ?? undefined,
    inscricaoEstadual: c.stateRegistration ?? undefined,
    inscricaoMunicipal: c.municipalRegistration ?? undefined,
    codigoMunicipioIbge: c.cityIbge ?? undefined,
    crt: c.crt as Emitente["crt"],
    opcaoSimplesNacional: c.simplesOption as Emitente["opcaoSimplesNacional"],
    endereco: {
      logradouro: c.street ?? "",
      numero: c.number ?? "S/N",
      complemento: c.complement ?? undefined,
      bairro: c.district ?? "",
      municipio: c.city ?? "",
      uf: (c.state ?? "").toUpperCase(),
      cep: onlyDigits(c.zipCode),
      telefone: c.phone ?? undefined,
    },
  };
}

/**
 * O que falta no cadastro para emitir. Lista vazia = pode emitir.
 * Em simulação não exige certificado nem CSC (dá para treinar sem nada disso).
 */
export function fiscalProblems(c: FiscalConfig, kind: FiscalKindKey, now = new Date()): string[] {
  const p: string[] = [];
  const real = c.environment !== "simulacao";
  if (!c.cnpj || !isValidCnpj(c.cnpj)) p.push("CNPJ da empresa válido");
  else if (real && /[A-Z]/.test(normalizeCnpj(c.cnpj))) p.push("usar simulação para CNPJ alfanumérico");
  if (!c.legalName) p.push("razão social");
  if (!c.cityIbge || !/^\d{7}$/.test(c.cityIbge)) p.push("código IBGE do município (7 dígitos)");
  if (real) {
    if (!c.hasCertificate) p.push("certificado digital A1 (.pfx)");
    else if (c.certValidTo && c.certValidTo < now) p.push("certificado A1 dentro da validade (o atual venceu)");
  }
  if (kind === "nfce") {
    if (!grupoCsosn(c.defaultCsosn)) p.push(`CSOSN padrão implementado (${CSOSN_ACEITOS})`);
    if (![1, 2, 4].includes(c.crt)) p.push("regime Simples Nacional ou MEI (regime normal ainda não é suportado)");
    if (!c.stateRegistration) p.push("inscrição estadual");
    if (!c.street || !c.district || !c.city) p.push("endereço completo (rua, bairro e cidade)");
    if (!c.state || c.state.length !== 2) p.push("UF");
    if (onlyDigits(c.zipCode).length !== 8) p.push("CEP");
    if (real && (!c.cscId || !c.hasCsc)) p.push("CSC e ID do CSC (gerados no portal da SEFAZ)");
  } else {
    if (!c.defaultServiceCode || !/^\d{6}$/.test(c.defaultServiceCode)) {
      p.push("código de tributação nacional padrão dos serviços (6 dígitos)");
    }
  }
  return p;
}

/**
 * Valor de cada parte (produtos e serviços) já com a parte do desconto, sem perder centavo.
 * Itens de mesmo valor: o centavo que sobra fica com os produtos, qualquer que seja a ordem em que o banco
 * devolveu os itens. A nota e o arquivo do contador usam esta mesma conta.
 */
export function splitSaleTotals(sale: { items: Pick<FiscalSale["items"][number], "kind" | "totalCents">[]; discountCents: number }) {
  const items = [...sale.items].sort((a, b) => Number(a.kind !== "product") - Number(b.kind !== "product"));
  const discounts = ratearDesconto(
    items.map((i) => i.totalCents),
    sale.discountCents,
  );
  let productGross = 0;
  let productDiscount = 0;
  let serviceGross = 0;
  let serviceDiscount = 0;
  items.forEach((i, n) => {
    if (i.kind === "product") {
      productGross += i.totalCents;
      productDiscount += discounts[n];
    } else {
      serviceGross += i.totalCents;
      serviceDiscount += discounts[n];
    }
  });
  return {
    product: { gross: productGross, discount: productDiscount, net: productGross - productDiscount },
    service: { gross: serviceGross, discount: serviceDiscount, net: serviceGross - serviceDiscount },
  };
}

/**
 * Divide os pagamentos líquidos (sem troco) entre `parts` valores, proporcionalmente, por forma de
 * pagamento. A soma de cada parte bate exatamente com o valor dela.
 */
export function allocatePayments(
  payments: { method: string; amountCents: number }[],
  changeCents: number,
  parts: number[],
): { method: string; amountCents: number }[][] {
  // Troco sai do dinheiro.
  const net = payments.map((p) => ({ ...p }));
  let change = changeCents;
  for (const p of net) {
    if (change <= 0) break;
    if (p.method !== "dinheiro") continue;
    const take = Math.min(p.amountCents, change);
    p.amountCents -= take;
    change -= take;
  }
  const usable = net.filter((p) => p.amountCents > 0);
  const out: { method: string; amountCents: number }[][] = parts.map(() => []);
  const remaining = [...parts];
  usable.forEach((p, idx) => {
    const last = idx === usable.length - 1;
    // Rateio pelo que falta em cada parte; o último pagamento fecha as contas.
    const totalRemaining = remaining.reduce((s, v) => s + v, 0);
    const shares = last
      ? remaining.map((r) => r)
      : ratearDesconto(remaining, Math.min(p.amountCents, totalRemaining));
    shares.forEach((v, i) => {
      if (v > 0) {
        out[i].push({ method: p.method, amountCents: v });
        remaining[i] -= v;
      }
    });
  });
  return out;
}

function quantityNumber(q: string | number) {
  return typeof q === "number" ? q : Number(q);
}

/** NFC-e com os produtos da venda. Null se a venda não tem produtos. */
export function saleToNfce(sale: FiscalSale, c: FiscalConfig): Venda | null {
  const products = sale.items.filter((i) => i.kind === "product");
  if (products.length === 0) return null;
  const totals = splitSaleTotals(sale);
  const onlyProducts = products.length === sale.items.length;

  let pagamentos: Pagamento[];
  if (onlyProducts) {
    // Venda só de produtos: manda os pagamentos como foram (com troco, vira vTroco na nota).
    pagamentos = sale.payments.map((p) => ({ forma: PAYMENT_CODES[p.method] ?? "99", valorCentavos: p.amountCents }));
  } else {
    const [prod] = allocatePayments(sale.payments, sale.changeCents, [totals.product.net, totals.service.net]);
    pagamentos = prod.map((p) => ({ forma: PAYMENT_CODES[p.method] ?? "99", valorCentavos: p.amountCents }));
  }

  const itens: ItemVenda[] = products.map((i) => ({
    codigo: i.code,
    descricao: i.description,
    ncm: onlyDigits(i.ncm || c.defaultNcm || ""),
    quantidade: quantityNumber(i.quantity),
    unidade: i.unit,
    valorUnitarioCentavos: i.unitPriceCents,
    cfop: i.cfop || c.defaultCfop,
    icmsSituacaoTributaria: i.csosn?.trim() || c.defaultCsosn,
    icmsOrigem: 0,
  }));

  for (const item of itens) {
    if (!grupoCsosn(item.icmsSituacaoTributaria ?? "")) throw new Error(`${item.descricao}: ${CSOSN_NAO_SUPORTADO}`);
  }
  const doc = normalizeCnpj(sale.customer?.document);
  return {
    referencia: sale.id,
    emitente: emitenteFrom(c),
    itens,
    pagamentos,
    descontoCentavos: totals.product.discount,
    cpfConsumidor: /^\d{11}$/.test(doc) && isValidCpf(doc) ? doc : undefined,
    // Preserva o contrato atual do caixa fora do laboratório (identificação por CPF).
    cnpjConsumidor: c.environment === "simulacao" && isValidCnpj(doc) ? doc : undefined,
    nomeConsumidor: doc.length === 11 || doc.length === 14 ? sale.customer?.name : undefined,
    dataEmissao: new Date(),
  };
}

/** Produtos sem NCM (nem padrão da empresa): a SEFAZ rejeita, então avisamos antes. */
export function itemsMissingNcm(sale: FiscalSale, c: FiscalConfig): string[] {
  return sale.items
    .filter((i) => i.kind === "product" && !/^\d{8}$/.test(onlyDigits(i.ncm || c.defaultNcm || "")))
    .map((i) => i.description);
}

/** NFS-e (DPS nacional) com os serviços da venda. Null se não tem serviço. */
export function saleToNfse(sale: FiscalSale, c: FiscalConfig): Servico | null {
  const services = sale.items.filter((i) => i.kind === "service");
  if (services.length === 0) return null;
  const totals = splitSaleTotals(sale);
  const codes = [...new Set(services.map((s) => s.serviceCode || c.defaultServiceCode || ""))];
  if (codes.length > 1) {
    throw new Error("Os serviços desta venda têm códigos de tributação diferentes. Ajuste o cadastro para usar o mesmo código.");
  }
  const doc = normalizeCnpj(sale.customer?.document);
  const tomador = sale.customer
    ? {
        nome: sale.customer.name,
        ...(doc.length === 11 ? { cpf: doc } : doc.length === 14 ? { cnpj: doc } : {}),
        ...(sale.customer.email ? { email: sale.customer.email } : {}),
      }
    : undefined;
  const descricao = services
    .map((s) => (quantityNumber(s.quantity) === 1 ? s.description : `${s.description} (${quantityNumber(s.quantity)}x)`))
    .join(", ");
  return {
    referencia: sale.id,
    emitente: emitenteFrom(c),
    tomador,
    descricao: descricao.slice(0, 2000),
    valorCentavos: totals.service.net,
    codigoTributacaoNacional: codes[0],
    dataEmissao: new Date(),
  };
}

/** URL do QR Code da NFC-e, de dentro do XML autorizado. */
export function qrCodeFromXml(xml: string | null | undefined): string | null {
  if (!xml) return null;
  const m = xml.match(/<qrCode>(?:<!\[CDATA\[)?([\s\S]*?)(?:\]\]>)?<\/qrCode>/);
  return m ? m[1].trim() : null;
}

/** Chave de acesso formatada em blocos de 4 (como no DANFE). */
export function formatAccessKey(key: string | null | undefined): string {
  return (key ?? "").replace(/\s/g, "").replace(/([0-9A-Z]{4})(?=[0-9A-Z])/g, "$1 ");
}

export const FISCAL_ENV_LABELS: Record<FiscalEnv, string> = {
  simulacao: "Simulação (não envia nada)",
  homologacao: "Homologação (teste na SEFAZ, sem valor fiscal)",
  producao: "Produção (nota de verdade)",
};

export const FISCAL_ENV_SHORT: Record<FiscalEnv, string> = {
  simulacao: "simulação",
  homologacao: "homologação",
  producao: "produção",
};

export const FISCAL_STATUS_LABELS: Record<string, string> = {
  simulado: "Simulada",
  processando: "Processando",
  autorizado: "Autorizada",
  rejeitado: "Rejeitada",
  cancelado: "Cancelada",
  erro: "Erro",
  contingencia: "Contingência (falta transmitir)",
};
