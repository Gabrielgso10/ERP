"use server";

import { getCurrentCompany, requireSession } from "@/server/auth";
import { createSale, DiscardedRequestError, PriceChangedError, resolveSaleRequest, SaleError, type CurrentPrice, type RequestResolution } from "@/server/sales";
import { autoEmitForSale, listSaleDocuments } from "@/server/fiscal/emit";
import { getFiscalSettings } from "@/server/fiscal/settings";
import { creditSummary } from "@/server/credit";
import { can } from "@/lib/permissions";
import { hasModule } from "@/lib/segments";
import { isUuid } from "@/lib/ids";
import type { SaleInput } from "@/lib/sales";

type FiscalOutcome = { kind: "nfce" | "nfse"; ok: boolean; message: string };

export type FinalizeResult =
  | {
      ok: true;
      id: string;
      number: number;
      totalCents: number;
      changeCents: number;
      /** A venda já tinha sido gravada numa tentativa anterior (a resposta se perdeu): nada novo foi gravado. */
      replayed: boolean;
      /** Notas emitidas sozinhas (se a emissão automática estiver ligada) ou, na repetição, as já gravadas. */
      fiscal: FiscalOutcome[];
    }
  /**
   * `prices`: a venda não foi gravada porque estes preços mudaram no cadastro.
   * `settled`: a tentativa já tem desfecho definitivo (ex.: a venda gravada foi cancelada); o PDV pode liberá-la.
   */
  | { ok: false; message: string; prices?: CurrentPrice[]; settled?: boolean };

/**
 * Na repetição, a nota não é emitida de novo: devolve o que já está gravado para a venda. Se a primeira
 * tentativa caiu antes de emitir, a emissão fica para a tela da venda, onde é explícita.
 */
async function persistedFiscal(companyId: string, saleId: string): Promise<FiscalOutcome[]> {
  const docs = await listSaleDocuments(companyId, saleId);
  const latest = new Map<string, (typeof docs)[number]>();
  for (const doc of docs) if (!latest.has(doc.kind)) latest.set(doc.kind, doc);
  const out = [...latest.values()].map((doc) => ({
    kind: doc.kind,
    ok: !["rejeitado", "erro", "cancelado"].includes(doc.status),
    message: doc.status === "cancelado" ? "Nota cancelada." : doc.message ?? "",
  }));
  if (!out.length && (await getFiscalSettings(companyId))?.autoEmit) {
    out.push({ kind: "nfce", ok: false, message: "A nota desta venda ainda não aparece. Confira na tela da venda e emita por lá se precisar." });
  }
  return out;
}

export async function finalizeSale(input: SaleInput): Promise<FinalizeResult> {
  const session = await requireSession();
  if (!can(session, "vender")) return { ok: false, message: "Seu acesso não permite vender." };
  try {
    const allowCredit = can(session, "crediario") && hasModule(await getCurrentCompany(), "crediario");
    const sale = await createSale(session, input, { allowCredit });
    if (sale.replayed) {
      if (sale.canceled) {
        return { ok: false, settled: true, message: `A venda nº ${sale.number} desta tentativa foi registrada e depois cancelada. Nada foi lançado de novo.` };
      }
      return { ok: true, ...sale, fiscal: await persistedFiscal(session.companyId, sale.id) };
    }
    // Sem revalidatePath: ele faria a resposta trazer o PDV inteiro (com todos os produtos) antes de a venda
    // aparecer como registrada. Quem chama atualiza as telas depois, com router.refresh().
    const fiscal = await autoEmitForSale(session, sale.id).catch((err) => {
      console.error(err);
      return [{ kind: "nfce" as const, ok: false, message: "Erro ao emitir a nota. Tente pela tela da venda." }];
    });
    return { ok: true, ...sale, fiscal };
  } catch (err) {
    if (err instanceof PriceChangedError) return { ok: false, message: err.message, prices: err.prices };
    if (err instanceof DiscardedRequestError) return { ok: false, settled: true, message: err.message };
    if (err instanceof SaleError) return { ok: false, message: err.message };
    throw err;
  }
}

/** O que o cliente já deve no crediário, para quem vende decidir antes de parcelar. Nulo sem acesso. */
export async function customerCreditAction(customerId: string): Promise<{ openCents: number; overdueCents: number } | null> {
  const session = await requireSession();
  if (!can(session, "crediario") || !isUuid(customerId)) return null;
  const { openCents, overdueCents } = await creditSummary(session.companyId, customerId);
  return { openCents, overdueCents };
}

/**
 * Conferência de uma tentativa sem resposta quando o PDV não tem mais o pedido (recarregou, remontou ou
 * outra pessoa usou o aparelho no meio): desfecho definitivo, ou a venda gravada, ou a chave descartada
 * de vez. Só responde por tentativas da própria pessoa.
 */
export async function resolveSaleRequestAction(requestId: string): Promise<RequestResolution | { state: "negado"; message: string }> {
  const session = await requireSession();
  if (!can(session, "vender")) return { state: "negado", message: "Seu acesso não permite vender." };
  if (!isUuid(requestId)) return { state: "descartada" };
  return resolveSaleRequest(session, requestId);
}
