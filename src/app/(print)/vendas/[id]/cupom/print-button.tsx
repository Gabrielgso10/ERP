"use client";

import { useEffect, useEffectEvent, useState } from "react";
import type { ReceiptData } from "@/lib/receipt-data";
import { getDeviceSettings } from "@/components/device-settings";
import { PrinterError, printDirect } from "@/components/printer";
import { printPage } from "@/components/receipt-printer";

export function PrintButton({ auto, receipt }: { auto: boolean; receipt: ReceiptData }) {
  const [message, setMessage] = useState<string | null>(null);

  async function print() {
    if (getDeviceSettings().mode === "sistema") return printPage();
    setMessage("Enviando para a impressora...");
    try {
      await printDirect(receipt);
      setMessage("Cupom enviado para a impressora.");
    } catch (e) {
      setMessage(e instanceof PrinterError ? e.message : "Falha ao imprimir.");
    }
  }

  const printOnOpen = useEffectEvent(() => void print());
  useEffect(() => {
    if (!auto) return;
    // Adiado para o modo de desenvolvimento, que monta duas vezes, não imprimir em dobro.
    const timer = setTimeout(printOnOpen, 0);
    return () => clearTimeout(timer);
  }, [auto]);

  return (
    <div className="mx-auto w-[302px] px-3 pt-3 print:hidden">
      <div className="flex gap-2">
        <button onClick={() => void print()} className="rounded-md bg-emerald-600 px-4 py-2 text-sm font-medium text-white">
          Imprimir
        </button>
        <button onClick={() => window.close()} className="rounded-md border border-slate-300 px-4 py-2 text-sm">
          Fechar
        </button>
      </div>
      {message && (
        <p role="status" className="mt-2 text-sm">
          {message}
        </p>
      )}
    </div>
  );
}
