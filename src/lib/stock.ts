import { z } from "zod";
import { addDaysISO } from "./finance";
import { isValidDocument, normalizeCnpj, onlyDigits, parseMoneyToCents, parseQuantity, todayISO } from "./format";
import { isMeasured } from "./units";

/**
 * Regras de estoque, compras e produção sem acesso a banco (testáveis).
 * Quantidades viajam como string decimal com 3 casas ("1.500"); as contas são feitas
 * em milésimos inteiros para não acumular erro de ponto flutuante. Valores em centavos.
 */

export type StockReasonValue =
  | "venda"
  | "cancelamento_venda"
  | "ajuste"
  | "estoque_inicial"
  | "compra"
  | "cancelamento_compra"
  | "inventario"
  | "perda"
  | "uso_interno"
  | "producao"
  | "cancelamento_producao";

export const STOCK_REASON_LABEL: Record<StockReasonValue, string> = {
  venda: "Venda",
  cancelamento_venda: "Venda cancelada",
  ajuste: "Ajuste (correção)",
  estoque_inicial: "Estoque inicial",
  compra: "Compra (entrada)",
  cancelamento_compra: "Compra estornada",
  inventario: "Inventário",
  perda: "Perda / quebra / vencido",
  uso_interno: "Uso interno",
  producao: "Produção",
  cancelamento_producao: "Produção estornada",
};

/** Motivos do ajuste manual. Perda e uso interno sempre tiram do estoque. */
export const ADJUST_REASONS = [
  { value: "perda", label: "Perda / quebra / vencido", direction: "saida" },
  { value: "uso_interno", label: "Uso interno / consumo da casa", direction: "saida" },
  { value: "ajuste", label: "Correção (entrada ou saída)", direction: null },
] as const;
export type AdjustReason = (typeof ADJUST_REASONS)[number]["value"];

/* ------------------------------ quantidades ----------------------------- */

export const toMilli = (q: string | number) => Math.round(Number(q) * 1000);
export const fromMilli = (m: number) => (m / 1000).toFixed(3);

/** Quantidade × valor unitário em centavos, arredondado. */
export function lineCents(quantity: string | number, unitCents: number): number {
  return Math.round((toMilli(quantity) * unitCents) / 1000);
}

/* --------------------------------- custo -------------------------------- */

/**
 * Custo médio ponderado depois de uma entrada. Se o estoque atual está zerado ou
 * negativo, o custo passa a ser o da entrada (não há saldo para ponderar).
 */
export function averageCostCents(currentQty: string | number, currentCostCents: number, inQty: string | number, inUnitCostCents: number): number {
  const cur = toMilli(currentQty);
  const add = toMilli(inQty);
  if (add <= 0) return currentCostCents;
  if (cur <= 0) return inUnitCostCents;
  return Math.round((cur * currentCostCents + add * inUnitCostCents) / (cur + add));
}

/**
 * Rateia frete (soma) e desconto (subtrai) entre os itens, proporcional ao valor de cada um.
 * Devolve o total ajustado de cada item; a soma bate exatamente com subtotal + frete - desconto.
 */
export function allocateExtras(itemTotals: number[], freightCents: number, discountCents: number): number[] {
  const subtotal = itemTotals.reduce((a, b) => a + b, 0);
  const extra = freightCents - discountCents;
  if (!itemTotals.length) return [];
  if (extra === 0) return [...itemTotals];
  const base = subtotal > 0 ? itemTotals : itemTotals.map(() => 1);
  const baseSum = base.reduce((a, b) => a + b, 0);
  const shares = base.map((v) => (extra * v) / baseSum);
  const floored = shares.map((s) => Math.floor(s));
  let rest = extra - floored.reduce((a, b) => a + b, 0);
  // Maior resto recebe o centavo que sobrou.
  const order = shares.map((s, i) => ({ i, r: s - Math.floor(s) })).sort((a, b) => b.r - a.r);
  for (const { i } of order) {
    if (rest <= 0) break;
    floored[i] += 1;
    rest -= 1;
  }
  return itemTotals.map((v, i) => v + floored[i]);
}

/** Custo unitário de cada item já com frete e desconto rateados. */
export function landedUnitCosts(items: { quantity: string; totalCents: number }[], freightCents: number, discountCents: number): number[] {
  const totals = allocateExtras(
    items.map((i) => i.totalCents),
    freightCents,
    discountCents,
  );
  return items.map((it, i) => {
    const q = toMilli(it.quantity);
    return q > 0 ? Math.max(0, Math.round((totals[i] * 1000) / q)) : 0;
  });
}

/* ------------------------------- margens -------------------------------- */

export type Margin = {
  profitCents: number;
  /** Margem sobre o preço de venda (%). Nulo quando o preço é zero. */
  marginPct: number | null;
  /** Markup sobre o custo (%). Nulo quando o custo é zero. */
  markupPct: number | null;
};

export function margin(priceCents: number, costCents: number): Margin {
  const profitCents = priceCents - costCents;
  return {
    profitCents,
    marginPct: priceCents > 0 ? (profitCents / priceCents) * 100 : null,
    markupPct: costCents > 0 ? (profitCents / costCents) * 100 : null,
  };
}

export function formatPct(v: number | null): string {
  if (v == null || !Number.isFinite(v)) return "—";
  return `${v.toLocaleString("pt-BR", { maximumFractionDigits: 1 })}%`;
}

/** Preço sugerido para chegar numa margem-alvo sobre o preço (ex.: 60%). */
export function priceForMargin(costCents: number, targetMarginPct: number): number | null {
  if (targetMarginPct >= 100 || targetMarginPct < 0) return null;
  return Math.ceil(costCents / (1 - targetMarginPct / 100));
}

/* --------------------------- ficha técnica ------------------------------ */

export type RecipeLine = { quantity: string; costCents: number };

/** Custo de uma receita (todos os insumos) e por unidade produzida. */
export function recipeCost(lines: RecipeLine[], recipeYield: string | number | null) {
  const batchCostCents = lines.reduce((acc, l) => acc + lineCents(l.quantity, l.costCents), 0);
  const y = recipeYield == null ? 0 : toMilli(recipeYield);
  const unitCostCents = y > 0 ? Math.round((batchCostCents * 1000) / y) : 0;
  return { batchCostCents, unitCostCents };
}

/** Quanto de cada insumo sai numa produção de `batches` receitas. */
export function scaleRecipe<T extends { quantity: string }>(lines: T[], batches: string | number): (T & { consumed: string })[] {
  const b = toMilli(batches);
  return lines.map((l) => ({ ...l, consumed: fromMilli(Math.round((toMilli(l.quantity) * b) / 1000)) }));
}

/* ------------------------- sugestão de compra --------------------------- */

/**
 * Quanto comprar de um produto abaixo do mínimo: o suficiente para chegar ao dobro
 * do estoque mínimo (sem mínimo, até zerar o negativo). Em unidades inteiras (UN, CX...) arredonda para cima.
 */
export function suggestedPurchaseQty(stockQty: string | number, minStock: string | number, unit: string): string {
  const min = toMilli(minStock);
  // Sem mínimo definido, só repõe o que ficou negativo.
  const need = Math.max(0, (min > 0 ? 2 * min : 0) - toMilli(stockQty));
  const fractional = isMeasured(unit);
  return fromMilli(fractional ? need : Math.ceil(need / 1000) * 1000);
}

export function isLowStock(p: { stockQty: string | number; minStock: string | number }): boolean {
  const qty = toMilli(p.stockQty);
  return qty < 0 || (toMilli(p.minStock) > 0 && qty <= toMilli(p.minStock));
}

/* ------------------------- contas a pagar da compra ---------------------- */

/** Parcelas da compra a cada `intervalDays` dias (boleto 28/35/42, por exemplo). */
export function buildPayables(totalCents: number, firstDueDate: string, count: number, intervalDays: number) {
  const n = Math.max(1, Math.min(24, Math.floor(count)));
  const base = Math.floor(totalCents / n);
  const rest = totalCents - base * n;
  return Array.from({ length: n }, (_, i) => ({
    installment: i + 1,
    dueDate: addDaysISO(firstDueDate, i * intervalDays),
    amountCents: base + (i === 0 ? rest : 0),
  }));
}

/* ---------------------------- validações -------------------------------- */

const optText = z
  .string()
  .trim()
  .optional()
  .nullable()
  .transform((v) => (v ? v : null));

const isoDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Data inválida");

const positiveQty = (label: string) =>
  z.union([z.string(), z.number()]).transform((v, ctx) => {
    const q = parseQuantity(String(v));
    if (q == null || Number(q) <= 0) {
      ctx.addIssue({ code: "custom", message: `${label} inválida` });
      return z.NEVER;
    }
    return q;
  });

const moneyField = (label: string) =>
  z
    .union([z.string(), z.number()])
    .optional()
    .transform((v, ctx) => {
      if (v == null || String(v).trim() === "") return 0;
      const cents = typeof v === "number" ? Math.round(v) : parseMoneyToCents(v);
      if (cents == null || cents < 0) {
        ctx.addIssue({ code: "custom", message: `${label} inválido` });
        return z.NEVER;
      }
      return cents;
    });

export const supplierSchema = z.object({
  name: z.string().trim().min(2, "Informe o nome"),
  document: z
    .string()
    .optional()
    .transform((v, ctx) => {
      const d = normalizeCnpj(v);
      if (d === "") return null;
      if (!isValidDocument(d)) {
        ctx.addIssue({ code: "custom", message: "CNPJ/CPF inválido" });
        return z.NEVER;
      }
      return d;
    }),
  contactName: optText,
  phone: optText.transform((v) => (v ? onlyDigits(v) || null : null)),
  email: optText.pipe(z.email("E-mail inválido").nullable()),
  notes: optText,
  active: z
    .string()
    .nullable()
    .optional()
    .transform((v) => v === "on" || v === "true"),
});

/** Pedido de compra como o formulário envia (itens em JSON). */
export const purchaseInputSchema = z.object({
  supplierId: z.string().uuid().nullable().optional().transform((v) => v ?? null),
  orderDate: isoDate,
  expectedDate: isoDate.nullable().optional().transform((v) => v ?? null),
  freight: moneyField("Frete"),
  discount: moneyField("Desconto"),
  notes: optText,
  items: z
    .array(
      z.object({
        originalId: z.string().uuid().optional(),
        productId: z.string().uuid("Escolha o produto"),
        quantity: positiveQty("Quantidade"),
        unitCost: moneyField("Custo"),
      }),
    )
    .min(1, "Inclua pelo menos um produto")
    .max(300, "Itens demais"),
});
export type PurchaseInput = z.input<typeof purchaseInputSchema>;

/** Soma itens + frete - desconto; devolve erro de regra se o total ficar negativo. */
export function purchaseTotals(items: { quantity: string; unitCostCents: number; invoiceTotalCents?: number }[], freightCents: number, discountCents: number) {
  // O preço unitário arredondado não recompõe necessariamente o vProd da nota.
  const lines = items.map((i) => i.invoiceTotalCents ?? lineCents(i.quantity, i.unitCostCents));
  const subtotalCents = lines.reduce((a, b) => a + b, 0);
  const totalCents = subtotalCents + freightCents - discountCents;
  return { lines, subtotalCents, totalCents, error: totalCents < 0 ? "O desconto é maior que o valor da compra." : null };
}

export const receiveSchema = z
  .object({
    receivedDate: isoDate,
    invoiceNumber: optText,
    /** avista = pago hoje; prazo = parcelas; nada = não gerar conta (já lançada ou paga por fora). */
    payment: z.enum(["avista", "prazo", "nada"]).default("prazo"),
    paymentMethod: z.enum(["dinheiro", "pix", "cartao_debito", "cartao_credito", "outro"]).default("pix"),
    installments: z.coerce.number().int().min(1, "Mínimo 1").max(24, "Máximo 24").default(1),
    firstDueDate: isoDate.optional().or(z.literal("")).transform((v) => v || null),
    intervalDays: z.coerce.number().int().min(1).max(120).default(30),
  })
  .superRefine((v, ctx) => {
    if (v.payment === "prazo" && !v.firstDueDate) ctx.addIssue({ code: "custom", path: ["firstDueDate"], message: "Informe o 1º vencimento" });
  });

export const adjustSchema = z
  .object({
    reason: z.enum(["perda", "uso_interno", "ajuste"], { message: "Escolha o motivo" }),
    direction: z.enum(["entrada", "saida"]).default("saida"),
    quantity: positiveQty("Quantidade"),
    notes: z.string().trim().min(3, "Explique o motivo (mín. 3 letras)").max(300),
  })
  .transform((v) => {
    const forced = ADJUST_REASONS.find((r) => r.value === v.reason)?.direction;
    const direction = forced ?? v.direction;
    const signed = direction === "saida" ? `-${v.quantity}` : v.quantity;
    return { ...v, direction, signed: Number(signed).toFixed(3) };
  });

export const productionSchema = z.object({
  productId: z.string().uuid("Escolha o produto"),
  batches: positiveQty("Quantidade de receitas"),
  /** O que realmente saiu (opcional). Em branco = rendimento × receitas. */
  quantity: z
    .string()
    .optional()
    .transform((v, ctx) => {
      if (v == null || v.trim() === "") return null;
      const q = parseQuantity(v);
      if (q == null || Number(q) <= 0) {
        ctx.addIssue({ code: "custom", message: "Quantidade produzida inválida" });
        return z.NEVER;
      }
      return q;
    }),
  notes: optText,
});

/** Linha da ficha técnica como o formulário envia. */
export const recipeSchema = z.object({
  recipeYield: positiveQty("Rendimento"),
  items: z
    .array(z.object({ ingredientId: z.string().uuid("Escolha o insumo"), quantity: positiveQty("Quantidade") }))
    .min(1, "Inclua pelo menos um insumo")
    .max(100),
});

export function defaultReceiveDate() {
  return todayISO();
}
