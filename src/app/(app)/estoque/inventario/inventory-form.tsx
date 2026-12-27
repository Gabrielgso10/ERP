"use client";

import { useActionState, useState } from "react";
import { confirmSubmit } from "@/components/confirm";
import { Button, FormMessage, Input } from "@/components/ui";
import { Qty, QtyInput } from "@/components/quantity";
import { parseQuantity } from "@/lib/format";
import { unitName } from "@/lib/units";
import { inventoryAction } from "../actions";
import { SignedQty } from "../tabs";

type Row = { id: string; name: string; unit: string; category: string | null; stockQty: string };

export function InventoryForm({ rows }: { rows: Row[] }) {
  const [state, action, pending] = useActionState(inventoryAction, {});
  const [counts, setCounts] = useState<Record<string, string>>({});
  const filled = Object.values(counts).filter((v) => v.trim() !== "").length;
  return (
    <form
      action={action}
      onSubmit={confirmSubmit({ message: `Ajustar o estoque de ${filled} produto(s) para a quantidade contada?`, confirmLabel: "Ajustar estoque" })}
      className="space-y-4"
    >
      <FormMessage message={state.message} ok={state.ok} />
      <div className="table-card">
        <table className="w-full text-left text-sm">
          <thead className="bg-slate-50 text-slate-600">
            <tr>
              <th className="px-4 py-2">Produto</th>
              <th className="hidden px-4 py-2 sm:table-cell">Categoria</th>
              <th className="px-4 py-2 text-right">No sistema</th>
              <th className="w-40 px-4 py-2">Contado</th>
              <th className="px-4 py-2 text-right">Diferença</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {rows.map((r) => {
              const name = `count_${r.id}`;
              const raw = counts[r.id] ?? "";
              const q = raw.trim() ? parseQuantity(raw) : null;
              const diff = q != null ? (Number(q) - Number(r.stockQty)).toFixed(3) : null;
              return (
                <tr key={r.id}>
                  <td className="px-4 py-2">{r.name}</td>
                  <td className="hidden px-4 py-2 text-slate-600 sm:table-cell">{r.category}</td>
                  <td className="px-4 py-2 text-right">
                    <Qty value={r.stockQty} unit={r.unit} />
                  </td>
                  <td className="px-4 py-2">
                    <QtyInput
                      name={name}
                      unit={r.unit}
                      aria-label={`Contado de ${r.name} em ${unitName(r.unit)}`}
                      className="min-w-32"
                      value={raw}
                      onChange={(e) => setCounts((c) => ({ ...c, [r.id]: e.target.value }))}
                    />
                    {state.errors?.[name] && <p className="text-xs text-red-600">{state.errors[name]}</p>}
                  </td>
                  <td className="px-4 py-2 text-right">{diff != null ? <SignedQty value={diff} unit={r.unit} /> : ""}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      <div className="flex flex-wrap items-end gap-3">
        <label className="flex flex-col gap-1 text-sm">
          <span className="text-slate-600">Observação (opcional)</span>
          <Input name="notes" defaultValue={state.values?.notes} placeholder="Ex.: contagem de fim de mês" className="w-72" />
        </label>
        <Button disabled={pending || filled === 0}>{pending ? "Salvando..." : `Salvar contagem (${filled})`}</Button>
      </div>
    </form>
  );
}
