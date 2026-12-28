"use client";

import { useState, useTransition } from "react";
import { Button, FormMessage } from "@/components/ui";
import type { FormState } from "@/lib/validators";
import { transmitContingencyAction } from "../vendas/[id]/fiscal-actions";

/** Aviso de NFC-e em contingência com o botão para transmitir todas. */
export function TransmitPending({ count, oldest }: { count: number; oldest: string }) {
  const [result, setResult] = useState<FormState>({});
  const [pending, start] = useTransition();
  return (
    <div role="status" className="mb-4 rounded-md border border-amber-300 bg-amber-50 px-4 py-3 text-sm text-amber-900">
      <div className="flex flex-wrap items-center gap-3">
        <p className="flex-1">
          <strong>{count} NFC-e em contingência</strong> esperando transmissão (a mais antiga é de {oldest}). A SEFAZ exige o envio até
          o fim do primeiro dia útil depois da emissão.
        </p>
        <Button type="button" disabled={pending} onClick={() => start(async () => setResult(await transmitContingencyAction()))}>
          {pending ? "Transmitindo..." : "Transmitir pendentes"}
        </Button>
      </div>
      <FormMessage message={result.message} ok={result.ok} />
    </div>
  );
}
