"use client";

import { useActionState, useMemo, useState } from "react";
import { Button, ButtonLink, Card, Field, FormMessage, Input, Select, Textarea } from "@/components/ui";
import { UnitTag } from "@/components/quantity";
import { centsToInput, formatMoney, formatQuantity, parseMoneyToCents, parseQuantity } from "@/lib/format";
import { errorBeep, useScanner } from "@/components/use-scanner";
import { findByCode } from "@/lib/scanner";
import { lineCents } from "@/lib/stock";
import { savePurchaseAction } from "./actions";

export type PurchaseProduct = { id: string; name: string; unit: string; costCents: number; lastCostCents: number | null; stockQty: string; sellable: boolean; sku: string | null; barcode: string | null };
type Row = { key: number; productId: string; quantity: string; unitCost: string };
export type PurchaseFormInitial = {
  supplierId: string;
  orderDate: string;
  expectedDate: string;
  freight: string;
  discount: string;
  notes: string;
  items: { id?: string; totalCents?: number; productId: string; quantity: string; unitCostCents: number }[];
};

const qtyInput = (q: string) => String(Number(q)).replace(".", ",");

export function PurchaseForm({
  purchaseId,
  suppliers,
  products,
  initial,
}: {
  purchaseId?: string;
  suppliers: { id: string; name: string }[];
  products: PurchaseProduct[];
  initial: PurchaseFormInitial;
}) {
  const [state, action, pending] = useActionState(savePurchaseAction.bind(null, purchaseId ?? null), {});
  const productMap = useMemo(() => new Map(products.map((p) => [p.id, p])), [products]);
  const [nextKey, setNextKey] = useState(initial.items.length + 1);
  const [rows, setRows] = useState<Row[]>(
    initial.items.length
      ? initial.items.map((i, k) => ({ key: k, productId: i.productId, quantity: qtyInput(i.quantity), unitCost: centsToInput(i.unitCostCents) }))
      : [{ key: 0, productId: "", quantity: "", unitCost: "" }],
  );
  const [supplierId, setSupplierId] = useState(initial.supplierId);
  const [orderDate, setOrderDate] = useState(initial.orderDate);
  const [expectedDate, setExpectedDate] = useState(initial.expectedDate);
  const [freight, setFreight] = useState(initial.freight);
  const [discount, setDiscount] = useState(initial.discount);
  const [notes, setNotes] = useState(initial.notes);

  const update = (key: number, patch: Partial<Row>) => setRows((rs) => rs.map((r) => (r.key === key ? { ...r, ...patch } : r)));
  const choose = (key: number, productId: string) => {
    const p = productMap.get(productId);
    update(key, { productId, unitCost: p ? centsToInput(p.lastCostCents ?? p.costCents) : "" });
  };
  const add = () => {
    setRows((rs) => [...rs, { key: nextKey, productId: "", quantity: "", unitCost: "" }]);
    setNextKey((k) => k + 1);
  };

  const [unknown, setUnknown] = useState<string | null>(null);
  // Ler o código soma 1 no produto que já está no pedido ou acrescenta uma linha.
  useScanner((code) => {
    const p = findByCode(products, code, (x) => [x.barcode, x.sku]);
    setUnknown(p ? null : `Código ${code} não está cadastrado.`);
    if (!p) return errorBeep();
    setRows((rs) => {
      const found = rs.find((r) => r.productId === p.id);
      if (found) {
        const quantity = String(Number(parseQuantity(found.quantity) ?? 0) + 1).replace(".", ",");
        return rs.map((r) => (r === found ? { ...r, quantity } : r));
      }
      const filled = { productId: p.id, quantity: "1", unitCost: centsToInput(p.lastCostCents ?? p.costCents) };
      const empty = rs.find((r) => !r.productId);
      return empty ? rs.map((r) => (r === empty ? { ...r, ...filled } : r)) : [...rs, { key: nextKey, ...filled }];
    });
    setNextKey((k) => k + 1);
  });

  const lineTotal = (r: Row) => {
    const q = parseQuantity(r.quantity);
    const c = parseMoneyToCents(r.unitCost);
    const previous = initial.items[r.key];
    if (previous?.totalCents != null && previous.productId === r.productId && previous.quantity === q && previous.unitCostCents === c) {
      return previous.totalCents;
    }
    return q && c != null ? lineCents(q, c) : 0;
  };
  const subtotal = rows.reduce((a, r) => a + lineTotal(r), 0);
  const total = subtotal + (parseMoneyToCents(freight) ?? 0) - (parseMoneyToCents(discount) ?? 0);

  const payload = JSON.stringify({
    supplierId: supplierId || null,
    orderDate,
    expectedDate: expectedDate || null,
    freight,
    discount,
    notes,
    items: rows.filter((r) => r.productId || r.quantity).map((r) => ({ originalId: initial.items[r.key]?.id, productId: r.productId, quantity: r.quantity, unitCost: r.unitCost })),
  });
  const forSale = products.filter((p) => p.sellable);
  const inputs = products.filter((p) => !p.sellable);

  return (
    <form action={action} className="max-w-5xl space-y-6">
      <input type="hidden" name="payload" value={payload} />
      <FormMessage message={state.message} ok={state.ok} />
      <FormMessage message={unknown ?? undefined} />
      <div className="grid gap-4 md:grid-cols-6">
        <Field label="Fornecedor" name="supplierId" hint={suppliers.length ? undefined : "Cadastre em Fornecedores"} className="md:col-span-3">
          <Select name="supplierId" value={supplierId} onChange={(e) => setSupplierId(e.target.value)}>
            <option value="">— sem fornecedor —</option>
            {suppliers.map((s) => (
              <option key={s.id} value={s.id}>
                {s.name}
              </option>
            ))}
          </Select>
        </Field>
        <Field label="Data do pedido" name="orderDate" className="md:col-span-1">
          <Input type="date" name="orderDate" value={orderDate} onChange={(e) => setOrderDate(e.target.value)} required />
        </Field>
        <Field label="Previsão de entrega" name="expectedDate" className="md:col-span-2">
          <Input type="date" name="expectedDate" value={expectedDate} onChange={(e) => setExpectedDate(e.target.value)} />
        </Field>
      </div>

      <Card className="p-0">
        <div className="overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead className="bg-slate-50 text-slate-600">
              <tr>
                <th className="px-3 py-2">Produto</th>
                <th className="w-32 px-3 py-2">Quantidade</th>
                <th className="w-36 px-3 py-2">Custo unitário (R$)</th>
                <th className="w-32 px-3 py-2 text-right">Total</th>
                <th className="w-10 px-3 py-2" />
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {rows.map((r) => {
                const p = productMap.get(r.productId);
                return (
                  <tr key={r.key}>
                    <td className="px-3 py-2">
                      <select
                        aria-label="Produto"
                        className="w-full rounded-md border border-slate-300 bg-white px-2 py-2 text-sm"
                        value={r.productId}
                        onChange={(e) => choose(r.key, e.target.value)}
                      >
                        <option value="">Escolha o produto...</option>
                        {inputs.length > 0 && (
                          <optgroup label="Insumos">
                            {inputs.map((x) => (
                              <option key={x.id} value={x.id}>
                                {x.name} ({x.unit})
                              </option>
                            ))}
                          </optgroup>
                        )}
                        <optgroup label="Produtos de venda">
                          {forSale.map((x) => (
                            <option key={x.id} value={x.id}>
                              {x.name} ({x.unit})
                            </option>
                          ))}
                        </optgroup>
                      </select>
                      {p && (
                        <p className="mt-1 text-xs text-slate-500">
                          Em estoque: {formatQuantity(p.stockQty)} {p.unit} · custo médio {formatMoney(p.costCents)}
                          {p.lastCostCents != null && ` · última compra ${formatMoney(p.lastCostCents)}`}
                        </p>
                      )}
                    </td>
                    <td className="px-3 py-2 align-top">
                      <div className="flex items-center gap-1">
                        <Input
                          aria-label="Quantidade"
                          inputMode="decimal"
                          className="w-full"
                          value={r.quantity}
                          onChange={(e) => update(r.key, { quantity: e.target.value })}
                        />
                        {p && <UnitTag unit={p.unit} />}
                      </div>
                    </td>
                    <td className="px-3 py-2 align-top">
                      <Input
                        aria-label="Custo unitário"
                        inputMode="decimal"
                        className="w-full"
                        placeholder="0,00"
                        value={r.unitCost}
                        onChange={(e) => update(r.key, { unitCost: e.target.value })}
                      />
                    </td>
                    <td className="px-3 py-2 text-right align-top tabular-nums">{formatMoney(lineTotal(r))}</td>
                    <td className="px-3 py-2 align-top">
                      <button
                        type="button"
                        aria-label="Remover item"
                        className="text-slate-400 hover:text-red-600"
                        onClick={() => setRows((rs) => (rs.length > 1 ? rs.filter((x) => x.key !== r.key) : rs))}
                      >
                        ✕
                      </button>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
        <div className="border-t border-slate-100 p-3">
          <Button type="button" variant="secondary" onClick={add}>
            + Adicionar produto
          </Button>
        </div>
      </Card>

      <div className="grid gap-4 md:grid-cols-6">
        <Field label="Observações" name="notes" className="md:col-span-3">
          <Textarea name="notes" rows={3} value={notes} onChange={(e) => setNotes(e.target.value)} />
        </Field>
        <div className="space-y-3 md:col-span-3">
          <div className="grid grid-cols-2 gap-3">
            <Field label="Frete (R$)" name="freight" hint="Rateado no custo dos itens">
              <Input name="freight" inputMode="decimal" placeholder="0,00" value={freight} onChange={(e) => setFreight(e.target.value)} />
            </Field>
            <Field label="Desconto (R$)" name="discount">
              <Input name="discount" inputMode="decimal" placeholder="0,00" value={discount} onChange={(e) => setDiscount(e.target.value)} />
            </Field>
          </div>
          <div className="rounded-md bg-slate-50 p-3 text-sm">
            <div className="flex justify-between">
              <span>Produtos</span>
              <span className="tabular-nums">{formatMoney(subtotal)}</span>
            </div>
            <div className="mt-1 flex justify-between text-base font-semibold">
              <span>Total da compra</span>
              <span className={total < 0 ? "text-red-600" : ""}>{formatMoney(total)}</span>
            </div>
          </div>
        </div>
      </div>

      <div className="flex gap-2">
        <Button disabled={pending}>{pending ? "Salvando..." : purchaseId ? "Salvar pedido" : "Criar pedido"}</Button>
        <ButtonLink href={purchaseId ? `/compras/${purchaseId}` : "/compras"} variant="secondary">
          Cancelar
        </ButtonLink>
      </div>
    </form>
  );
}
