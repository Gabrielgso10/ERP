"use server";

import { requireSession } from "@/server/auth";
import { createSale, PriceChangedError, SaleError, type CurrentPrice } from "@/server/sales";
import { autoEmitForSale } from "@/server/fiscal/emit";
import { can } from "@/lib/permissions";
import type { SaleInput } from "@/lib/sales";

export type FinalizeResult =
  | {
      ok: true;
      id: string;
      number: number;
      totalCents: number;
      changeCents: number;
      /** A venda já tinha sido gravada numa tentativa anterior (a resposta se perdeu): nada novo foi gravado. */
      replayed: boolean;
      /** Notas emitidas sozinhas (se a emissão automática estiver ligada). */
      fiscal: { kind: "nfce" | "nfse"; ok: boolean; message: string }[];
    }
  /** `prices`: a venda não foi gravada porque estes preços mudaram no cadastro. */
  | { ok: false; message: string; prices?: CurrentPrice[] };

export async function finalizeSale(input: SaleInput): Promise<FinalizeResult> {
  const session = await requireSession();
  if (!can(session, "vender")) return { ok: false, message: "Seu acesso não permite vender." };
  try {
    const sale = await createSale(session, input);
    // Sem revalidatePath: ele faria a resposta trazer o PDV inteiro (com todos os produtos) antes de a venda
    // aparecer como registrada. Quem chama atualiza as telas depois, com router.refresh().
    const fiscal = await autoEmitForSale(session, sale.id).catch((err) => {
      console.error(err);
      return [{ kind: "nfce" as const, ok: false, message: "Erro ao emitir a nota. Tente pela tela da venda." }];
    });
    return { ok: true, ...sale, fiscal };
  } catch (err) {
    if (err instanceof PriceChangedError) return { ok: false, message: err.message, prices: err.prices };
    if (err instanceof SaleError) return { ok: false, message: err.message };
    throw err;
  }
}
