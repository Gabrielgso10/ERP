"use client";

import { useCallback, useEffect, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import type { ReceiptData } from "@/lib/receipt-data";
import { getDeviceSettings } from "./device-settings";
import { openDrawer, PrinterError, printDirect } from "./printer";
import { ReceiptPaper } from "./receipt-paper";

/** Espera as imagens (logo) antes de abrir a impressão; se alguma falhar, imprime do mesmo jeito. */
export async function printPage() {
  await Promise.allSettled([...document.images].map((img) => img.decode()));
  window.print();
}

export type PrintState = { status: "idle" | "printing" | "sent" } | { status: "error"; message: string };

/**
 * Imprime um cupom sem sair da tela, do jeito escolhido em Aparelhos: direto na térmica ou pela
 * impressora instalada. `sheet` precisa estar na tela: é o que a impressora instalada recebe.
 */
export function useReceiptPrinter(): {
  state: PrintState;
  print: (load: () => Promise<ReceiptData | null>, opts?: { cash?: boolean }) => Promise<void>;
  kickDrawer: () => Promise<void>;
  reset: () => void;
  sheet: ReactNode;
} {
  const [state, setState] = useState<PrintState>({ status: "idle" });
  const [paper, setPaper] = useState<ReceiptData | null>(null);

  useEffect(() => {
    if (!paper) return;
    let active = true;
    void Promise.allSettled([...document.images].map((img) => img.decode())).then(() => {
      if (!active) return;
      // A folha continua montada: no celular print() volta antes de a página ser capturada.
      window.print();
    });
    return () => {
      active = false;
    };
  }, [paper]);

  const run = useCallback(async (job: () => Promise<void>) => {
    setState({ status: "printing" });
    try {
      await job();
      setState({ status: "sent" });
    } catch (e) {
      setState({ status: "error", message: e instanceof PrinterError ? e.message : "Não foi possível imprimir. Confira a internet e tente de novo." });
    }
  }, []);

  const print = useCallback(
    (load: () => Promise<ReceiptData | null>, { cash = false } = {}) =>
      run(async () => {
        const { mode, drawer } = getDeviceSettings();
        const data = await load();
        if (!data) throw new PrinterError("Cupom não encontrado ou fora do seu acesso.");
        if (mode === "direta") await printDirect(data, cash && drawer);
        else setPaper(data);
      }),
    [run],
  );

  const kickDrawer = useCallback(() => run(openDrawer), [run]);
  const reset = useCallback(() => {
    setState({ status: "idle" });
    setPaper(null);
  }, []);

  return {
    state,
    print,
    kickDrawer,
    reset,
    sheet: paper
      ? createPortal(
          <div className="print-sheet">
            <ReceiptPaper data={paper} />
          </div>,
          document.body,
        )
      : null,
  };
}
