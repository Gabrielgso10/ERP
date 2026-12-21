"use client";

import { useActionState } from "react";
import { centsToInput, todayISO } from "@/lib/format";
import { settleEntry } from "./actions";

/** Botão "Baixar" da lista: quita hoje pelo valor da conta. Para mudar valor/data, abra a conta. */
export function QuickSettle({ id, amountCents, label }: { id: string; amountCents: number; label: string }) {
  const [state, action, pending] = useActionState(settleEntry.bind(null, id), {});
  if (state.ok) return <span className="text-xs text-emerald-700">✓ {label === "Receber" ? "Recebida" : "Paga"}</span>;
  return (
    <form action={action} className="inline">
      <input type="hidden" name="paidDate" value={todayISO()} />
      <input type="hidden" name="paidAmount" value={centsToInput(amountCents)} />
      <button
        disabled={pending}
        title={state.message ?? `Marcar como ${label === "Receber" ? "recebida" : "paga"} hoje`}
        className="rounded-md border border-emerald-600 px-2 py-1 text-xs font-medium text-emerald-700 hover:bg-emerald-50 disabled:opacity-50"
      >
        {pending ? "..." : label}
      </button>
    </form>
  );
}
