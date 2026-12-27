"use server";

import { getReceipt } from "@/server/receipt";

/** Dados do cupom para imprimir sem sair da tela. A permissão é conferida em getReceipt. */
export async function loadReceipt(saleId: string) {
  return getReceipt(saleId);
}
