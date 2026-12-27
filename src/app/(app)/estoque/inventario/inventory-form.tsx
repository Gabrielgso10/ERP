"use client";

import { memo, useActionState, useCallback, useMemo, useRef, useState } from "react";
import { flushSync } from "react-dom";
import { confirmSubmit } from "@/components/confirm";
import { Button, FormMessage, Input } from "@/components/ui";
import { Qty, QtyInput } from "@/components/quantity";
import { errorBeep, useScanner } from "@/components/use-scanner";
import { findByCode } from "@/lib/scanner";
import { formatQuantity, parseQuantity } from "@/lib/format";
import { normalizeText } from "@/lib/search";
import { unitName } from "@/lib/units";
import { inventoryAction } from "../actions";
import { SignedQty } from "../tabs";

type Row = { id: string; name: string; unit: string; category: string | null; sku: string | null; barcode: string | null; stockQty: string };

/** Linhas montadas de cada vez: com milhares de produtos, a tela inteira travaria celulares simples. */
const STEP = 100;

export function InventoryForm({ rows }: { rows: Row[] }) {
  const [state, action, pending] = useActionState(inventoryAction, {});
  const [counts, setCounts] = useState<Record<string, string>>({});
  const [filter, setFilter] = useState("");
  const [limit, setLimit] = useState(STEP);
  /** Produto lido fora da parte montada da lista: passa a aparecer também. */
  const [scannedId, setScannedId] = useState<string | null>(null);
  const setCount = useCallback((id: string, value: string) => setCounts((c) => ({ ...c, [id]: value })), []);
  const names = useMemo(() => new Map(rows.map((r) => [r.id, normalizeText(r.name)])), [rows]);
  const term = normalizeText(filter);
  const matching = term ? rows.filter((r) => names.get(r.id)!.includes(term)) : rows;
  const shown = new Set(matching.slice(0, limit).map((r) => r.id));
  if (scannedId) shown.add(scannedId);
  // Produto já contado continua no formulário (escondido, se for o caso): é assim que ele é enviado.
  const mounted = rows.filter((r) => shown.has(r.id) || counts[r.id]?.trim());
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
    flushSync(() => setScannedId(row.id));
    const input = formRef.current?.elements.namedItem(`count_${row.id}`);
    if (input instanceof HTMLInputElement) {
      input.focus({ preventScroll: true });
      input.scrollIntoView({ block: "center" });
    }
    if (["KG", "G", "L", "ML"].includes(row.unit)) {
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
      {rows.length > STEP && (
        <Input
          name="filtro"
          type="search"
          aria-label="Filtrar produtos"
          placeholder="Filtrar pelo nome do produto"
          className="w-full max-w-md"
          value={filter}
          onChange={(e) => {
            setFilter(e.target.value);
            setLimit(STEP);
          }}
          onKeyDown={(e) => e.key === "Enter" && e.preventDefault()}
        />
      )}
      {scanned && (
        <div className="sticky top-16 z-10 lg:top-4">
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
            {mounted.map((r) => (
              <InventoryRow key={r.id} row={r} value={counts[r.id] ?? ""} error={state.errors?.[`count_${r.id}`]} hidden={!shown.has(r.id)} onChange={setCount} />
            ))}
          </tbody>
        </table>
        {matching.length === 0 && <p className="px-4 py-3 text-sm text-slate-500">Nenhum produto com esse filtro.</p>}
      </div>
      {matching.length > limit && (
        <div className="flex flex-wrap items-center gap-3 text-sm text-slate-600">
          <Button type="button" variant="secondary" onClick={() => setLimit((n) => n + STEP)}>
            Mostrar mais {Math.min(STEP, matching.length - limit)}
          </Button>
          {limit} de {matching.length} produtos na tela
        </div>
      )}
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

/** Uma linha por produto. Memorizada: digitar em uma não redesenha as outras. */
const InventoryRow = memo(function InventoryRow({
  row: r,
  value,
  error,
  hidden,
  onChange,
}: {
  row: Row;
  value: string;
  error?: string;
  hidden: boolean;
  onChange: (id: string, value: string) => void;
}) {
  const q = value.trim() ? parseQuantity(value) : null;
  const diff = q != null ? (Number(q) - Number(r.stockQty)).toFixed(3) : null;
  return (
    <tr hidden={hidden && !error}>
      <td data-main className="px-4 py-2">{r.name}</td>
      <td data-label="Categoria" className="px-4 py-2 text-slate-600">{r.category}</td>
      <td data-label="No sistema" className="px-4 py-2 text-right">
        <Qty value={r.stockQty} unit={r.unit} />
      </td>
      <td data-label="Contado" className="px-4 py-2">
        <QtyInput
          name={`count_${r.id}`}
          unit={r.unit}
          aria-label={`Contado de ${r.name} em ${unitName(r.unit)}`}
          className="min-w-32"
          value={value}
          onChange={(e) => onChange(r.id, e.target.value)}
        />
        {error && <p className="text-xs text-red-600">{error}</p>}
      </td>
      <td data-label={diff != null ? "Diferença" : undefined} className="px-4 py-2 text-right">{diff != null ? <SignedQty value={diff} unit={r.unit} /> : ""}</td>
    </tr>
  );
});
