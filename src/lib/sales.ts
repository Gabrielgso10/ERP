import { z } from "zod";
import { addDaysISO } from "./finance";
import { parseMoneyToCents, parseQuantity } from "./format";

export const MAX_INSTALLMENTS = 24;

/** Regras de venda/PDV sem acesso a banco (testáveis). Valores sempre em centavos. */

export const PAYMENT_METHODS = [
  { value: "dinheiro", label: "Dinheiro" },
  { value: "pix", label: "Pix" },
  { value: "cartao_debito", label: "Cartão de débito" },
  { value: "cartao_credito", label: "Cartão de crédito" },
  { value: "outro", label: "Outro" },
] as const;

/** Crediário da loja: não é dinheiro recebido, vira parcelas a receber do cliente (ver src/lib/credit.ts). */
export const CREDIT_METHOD = "crediario";

/** Formas de fechar uma venda: as de receber dinheiro (acima, usadas também nas contas) e o crediário. */
export const SALE_METHODS = [...PAYMENT_METHODS, { value: CREDIT_METHOD, label: "Crediário" }] as const;

export type PaymentMethodValue = (typeof SALE_METHODS)[number]["value"];

/** Quanto da venda fica no crediário. */
export function creditAmount(payments: { method: string; amountCents: number }[]): number {
  return payments.reduce((s, p) => s + (p.method === CREDIT_METHOD ? p.amountCents : 0), 0);
}

export function paymentLabel(method: string): string {
  return SALE_METHODS.find((m) => m.value === method)?.label ?? method;
}

/** Quantidade (string decimal, até 3 casas) x preço unitário -> total da linha em centavos. */
export function lineTotalCents(quantity: string | number, unitPriceCents: number): number {
  const milli = Math.round(Number(quantity) * 1000);
  return Math.round((milli * unitPriceCents) / 1000);
}

export type SaleLine = { quantity: string; unitPriceCents: number };
export type SalePaymentInput = { method: PaymentMethodValue; amountCents: number };

export type SaleTotals = {
  subtotalCents: number;
  discountCents: number;
  totalCents: number;
  paidCents: number;
  changeCents: number;
  /** Quanto ainda falta pagar (0 se já cobriu). */
  remainingCents: number;
};

export function computeTotals(lines: SaleLine[], discountCents: number, payments: SalePaymentInput[]): SaleTotals {
  const subtotalCents = lines.reduce((s, l) => s + lineTotalCents(l.quantity, l.unitPriceCents), 0);
  const discount = Math.min(Math.max(discountCents, 0), subtotalCents);
  const totalCents = subtotalCents - discount;
  const paidCents = payments.reduce((s, p) => s + p.amountCents, 0);
  return {
    subtotalCents,
    discountCents: discount,
    totalCents,
    paidCents,
    changeCents: Math.max(paidCents - totalCents, 0),
    remainingCents: Math.max(totalCents - paidCents, 0),
  };
}

/** Confere se a venda pode ser finalizada. Retorna a mensagem de erro ou null. */
export function validateSale(lines: SaleLine[], discountCents: number, payments: SalePaymentInput[]): string | null {
  if (lines.length === 0) return "Adicione pelo menos um item.";
  if (lines.some((l) => !(Number(l.quantity) > 0))) return "Quantidade precisa ser maior que zero.";
  const subtotal = computeTotals(lines, 0, []).subtotalCents;
  if (discountCents < 0) return "Desconto inválido.";
  if (discountCents > subtotal) return "O desconto não pode ser maior que o total.";
  if (payments.some((p) => !(p.amountCents > 0))) return "Informe o valor de cada pagamento.";
  const t = computeTotals(lines, discountCents, payments);
  if (t.totalCents > 0 && payments.length === 0) return "Informe a forma de pagamento.";
  if (t.paidCents < t.totalCents) return "O valor pago é menor que o total da venda.";
  const cash = payments.filter((p) => p.method === "dinheiro").reduce((s, p) => s + p.amountCents, 0);
  if (t.changeCents > cash) return "Troco só pode ser dado em dinheiro: o valor em Pix/cartão passa do total.";
  return null;
}

/** Dinheiro esperado na gaveta = abertura + suprimentos - sangrias + recebido em dinheiro (vendas e parcelas) - troco. */
export function expectedCash(input: {
  openingCents: number;
  suprimentosCents: number;
  sangriasCents: number;
  cashReceivedCents: number;
  changeCents: number;
  /** Parcelas do crediário recebidas em dinheiro. */
  installmentsCashCents?: number;
}): number {
  return (
    input.openingCents +
    input.suprimentosCents -
    input.sangriasCents +
    input.cashReceivedCents +
    (input.installmentsCashCents ?? 0) -
    input.changeCents
  );
}

/* --------------------------- validação do envio --------------------------- */

const uuid = z.string().regex(/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i, "Item inválido");

const qty = z.union([z.string(), z.number()]).transform((v, ctx) => {
  const q = parseQuantity(String(v));
  if (q == null || Number(q) <= 0) {
    ctx.addIssue({ code: "custom", message: "Quantidade inválida" });
    return z.NEVER;
  }
  return q;
});

const cents = (label: string) =>
  z.union([z.string(), z.number()]).transform((v, ctx) => {
    if (typeof v === "number") {
      if (!Number.isInteger(v) || v < 0) {
        ctx.addIssue({ code: "custom", message: `${label} inválido` });
        return z.NEVER;
      }
      return v;
    }
    if (v.trim() === "") return 0;
    const c = parseMoneyToCents(v);
    if (c == null || c < 0) {
      ctx.addIssue({ code: "custom", message: `${label} inválido` });
      return z.NEVER;
    }
    return c;
  });

/**
 * O que o PDV envia ao servidor. O preço cobrado NÃO vem do navegador: o servidor busca no cadastro.
 * `shownPriceCents` é o preço que estava na tela, só para recusar a venda se ele mudou.
 */
export const saleInputSchema = z.object({
  items: z
    .array(z.object({ kind: z.enum(["product", "service"]), id: uuid, quantity: qty, shownPriceCents: z.number().int().min(0) }))
    .min(1, "Adicione pelo menos um item.")
    .max(200, "Venda com itens demais."),
  customerId: uuid.nullable().optional().transform((v) => v ?? null),
  /** Agendamento que está sendo cobrado (salão/barbearia). */
  appointmentId: uuid.nullable().optional().transform((v) => v ?? null),
  /** Profissional que atendeu (opcional; vindo da agenda, o servidor usa o do agendamento). */
  professionalId: uuid.nullable().optional().transform((v) => v ?? null),
  discountCents: cents("Desconto").default(0),
  /** Chave de repetição gerada pelo PDV: a mesma chave nunca grava duas vendas. */
  requestId: uuid.nullable().optional().transform((v) => v ?? null),
  payments: z
    .array(
      z.object({
        method: z.enum(["dinheiro", "pix", "cartao_debito", "cartao_credito", "outro", "crediario"]),
        amountCents: cents("Pagamento"),
      }),
    )
    .max(10),
  /** Parcelas da parte no crediário. A data é conferida só ao gravar, para a repetição de uma venda antiga passar. */
  credit: z
    .object({
      count: z.number().int().min(1).max(MAX_INSTALLMENTS, `Máximo de ${MAX_INSTALLMENTS} parcelas.`),
      firstDueDate: z.string().refine((v) => /^\d{4}-\d{2}-\d{2}$/.test(v) && addDaysISO(v, 0) === v, "Informe o vencimento da primeira parcela."),
    })
    .nullable()
    .optional()
    .transform((v) => v ?? null),
  notes: z
    .string()
    .trim()
    .max(500)
    .optional()
    .transform((v) => (v ? v : null)),
});

export type SaleInput = z.input<typeof saleInputSchema>;
