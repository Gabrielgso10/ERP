"use client";

import { useActionState, useRef, useState } from "react";
import { confirmSubmit } from "@/components/confirm";
import { Button, FormMessage, Input } from "@/components/ui";
import { Qty, QtyInput } from "@/components/quantity";
import { errorBeep, useScanner } from "@/components/use-scanner";
import { formatQuantity, parseQuantity } from "@/lib/format";
import { findByCode } from "@/lib/scanner";
import { isMeasured, unitName } from "@/lib/units";
import { inventoryAction } from "../actions";
import { SignedQty } from "../tabs";

type Row = { id: string; name: string; unit: string; category: string | null; sku: string | null; barcode: string | null; stockQty: string };

export function InventoryForm({ rows }: { rows: Row[] }) {
  const [state, action, pending] = useActionState(inventoryAction, {});
  const [counts, setCounts] = useState<Record<string, string>>({});
  const filled = Object.values(counts).filter((v) => v.trim() !== "").length;
  const [scanned, setScanned] = useState<{ ok: boolean; message: string } | null>(null);
  const formRef = useRef<HTMLFormElement>(null);

  // Cada leitura soma 1 na contagem. O que é pesado (KG, L...) só recebe o cursor para digitar.
  useScanner((code) => {
    if (pending) return;
    const row = findByCode(rows, code, (r) => [r.barcode, r.sku]);
    if (!row) {
      errorBeep();
      setScanned({ ok: false, message: `Código ${code} não está nesta lista.` });
      return;
    }
    const input = formRef.current?.elements.namedItem(`count_${row.id}`);
    if (input instanceof HTMLInputElement) {
      input.focus({ preventScroll: true });
      input.scrollIntoView({ block: "center" });
    }
    if (isMeasured(row.unit)) {
      setScanned({ ok: true, message: `${row.name}: digite a quantidade em ${row.unit}.` });
      return;
    }
    const total = Number(parseQuantity(counts[row.id]) ?? 0) + 1;
    setCounts((c) => ({ ...c, [row.id]: String(Number(parseQuantity(c[row.id]) ?? 0) + 1).replace(".", ",") }));
    setScanned({ ok: true, message: `${row.name}: ${formatQuantity(total)} contado(s).` });
  });

  return (
    <form
      ref={formRef}
      action={action}
      onSubmit={confirmSubmit({ message: `Ajustar o estoque de ${filled} produto(s) para a quantidade contada?`, confirmLabel: "Ajustar estoque" })}
      className="space-y-4"
    >
      <FormMessage message={state.message} ok={state.ok} />
      {scanned && (
        <div className="sticky top-16 z-10 md:top-4">
          <FormMessage message={scanned.message} ok={scanned.ok} />
        </div>
      )}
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
