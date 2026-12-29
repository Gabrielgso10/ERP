import { addDaysISO, buildInstallments, formatDate } from "./finance";
import { formatMoney, todayISO } from "./format";

/**
 * Crediário da loja (parcelado fora do cartão): regras sem acesso a banco. A venda conta inteira no
 * faturamento do dia; cada parcela só vira entrada de dinheiro quando é recebida.
 */

export type CreditTerms = { count: number; firstDueDate: string };

export function creditPlan(amountCents: number, credit: CreditTerms) {
  return buildInstallments({ amountCents, firstDueDate: credit.firstDueDate, count: credit.count, mode: "parcelar" });
}

/** Confere a parte da venda que vai para o crediário. Retorna a mensagem de erro ou null. */
export function validateCredit(amountCents: number, credit: CreditTerms | null | undefined, customerId: string | null | undefined, today = todayISO()): string | null {
  if (!customerId) return "Escolha o cliente para vender no crediário.";
  if (!credit?.firstDueDate) return "Informe as parcelas do crediário.";
  if (credit.firstDueDate < today) return "O vencimento da primeira parcela já passou.";
  if (credit.firstDueDate > addDaysISO(today, 366)) return "O vencimento da primeira parcela passa de um ano. Confira a data.";
  if (amountCents < credit.count) return "O valor é pequeno demais para essa quantidade de parcelas.";
  return null;
}

/** Mensagem pronta para lembrar o cliente das parcelas atrasadas (abre no WhatsApp, quem envia é a pessoa). */
export function reminderMessage(customerName: string, companyName: string, overdue: { dueDate: string; amountCents: number }[]): string {
  const first = customerName.trim().split(/\s+/)[0] ?? customerName;
  const list = overdue.map((o) => `${formatDate(o.dueDate)}: ${formatMoney(o.amountCents)}`).join("\n");
  return `Olá, ${first}! Aqui é da ${companyName}. Consta em aberto no seu crediário:\n${list}\nSe já pagou, desconsidere. Qualquer dúvida, é só responder.`;
}
