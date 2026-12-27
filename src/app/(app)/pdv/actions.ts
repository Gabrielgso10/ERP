"use server";

import { revalidatePath } from "next/cache";
import { requireSession } from "@/server/auth";
import { createSale, SaleError } from "@/server/sales";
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
      /** Notas emitidas sozinhas (se a emissão automática estiver ligada). */
      fiscal: { kind: "nfce" | "nfse"; ok: boolean; message: string }[];
    }
  | { ok: false; message: string };

export async function finalizeSale(input: SaleInput): Promise<FinalizeResult> {
  const session = await requireSession();
  if (!can(session, "vender")) return { ok: false, message: "Seu acesso não permite vender." };
  try {
    const sale = await createSale(session, input);
    revalidatePath("/vendas");
    revalidatePath("/caixa");
    revalidatePath("/produtos");
    revalidatePath("/painel");
    revalidatePath("/agenda", "layout");
    const fiscal = await autoEmitForSale(session, sale.id).catch((err) => {
      console.error(err);
      return [{ kind: "nfce" as const, ok: false, message: "Erro ao emitir a nota. Tente pela tela da venda." }];
    });
    return { ok: true, ...sale, fiscal };
  } catch (err) {
    if (err instanceof SaleError) return { ok: false, message: err.message };
    throw err;
  }
}
