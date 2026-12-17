"use server";

import { revalidatePath } from "next/cache";
import { requireSession } from "@/server/auth";
import { createSale, SaleError } from "@/server/sales";
import type { SaleInput } from "@/lib/sales";

export type FinalizeResult =
  | { ok: true; id: string; number: number; totalCents: number; changeCents: number }
  | { ok: false; message: string };

export async function finalizeSale(input: SaleInput): Promise<FinalizeResult> {
  const session = await requireSession();
  try {
    const sale = await createSale(session, input);
    revalidatePath("/vendas");
    revalidatePath("/caixa");
    revalidatePath("/produtos");
    revalidatePath("/painel");
    revalidatePath("/agenda", "layout");
    return { ok: true, ...sale };
  } catch (err) {
    if (err instanceof SaleError) return { ok: false, message: err.message };
    throw err;
  }
}
