import { parseQuantity } from "./format";
import { allocateExtras, fromMilli, toMilli } from "./stock";

export type ReceiptItem = {
  id: string;
  description: string;
  unit: string;
  quantity: string;
  receivedQty: string;
  totalCents: number;
};

// A diferença entre acumulados evita cobrar o arredondamento em cada remessa.
function accrued(cents: number, delivered: number, ordered: number) {
  const denominator = BigInt(ordered);
  return Number((BigInt(cents) * BigInt(delivered) + denominator / BigInt(2)) / denominator);
}

export function calculateReceipt(
  items: ReceiptItem[],
  freight: number,
  discount: number,
  quantities: Record<string, string>,
) {
  const costs = allocateExtras(items.map((item) => item.totalCents), freight, discount);
  const lines: { itemId: string; quantity: string; cumulative: string }[] = [];
  let amountCents = 0;
  let complete = true;
  for (const [index, item] of items.entries()) {
    const ordered = toMilli(item.quantity);
    const prior = toMilli(item.receivedQty);
    const quantity = parseQuantity(quantities[item.id]);
    const delta = quantity === null ? -1 : toMilli(quantity);
    if (!Number.isSafeInteger(delta) || delta < 0 || ordered <= 0 || prior + delta > ordered) {
      return { error: `Confira a quantidade de ${item.description}. Use de zero até o saldo em aberto.` } as const;
    }
    if (prior + delta < ordered) complete = false;
    if (!delta) continue;
    amountCents += accrued(costs[index], prior + delta, ordered) - accrued(costs[index], prior, ordered);
    lines.push({ itemId: item.id, quantity: fromMilli(delta), cumulative: fromMilli(prior + delta) });
  }
  if (!lines.length) return { error: "Informe ao menos uma quantidade recebida." } as const;
  return { amountCents, complete, lines } as const;
}
