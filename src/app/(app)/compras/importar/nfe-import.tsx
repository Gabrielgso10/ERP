"use client";

import Link from "next/link";
import { useActionState, useMemo, useState, useTransition } from "react";
import { Button, Card, FormMessage, Input, Select, cx } from "@/components/ui";
import { Combobox } from "@/components/combobox";
import { UnitTag } from "@/components/quantity";
import { formatMoney, formatQuantity } from "@/lib/format";
import { UNIT_CODES, UNITS } from "@/lib/units";
import { formatDate } from "@/lib/finance";
import { importNfeAction, readNfeAction, type NfePreview } from "./actions";

type Product = { id: string; name: string; unit: string };
type Line = { productId: string; quantity: string; newName: string; newUnit: string; sellable: boolean; price: string };

const NEW_PRODUCT = { id: "novo", name: "+ Cadastrar como produto novo" };
const qtyInput = (q: string) => String(Number(q)).replace(".", ",");
// Mesma regra do servidor (parseQuantity): vírgula ou ponto como decimal.
const qtyApi = (q: string) => q.trim().replace(",", ".");
const qtyNumber = (q: string) => Number(qtyApi(q)) || 0;
const unitCost = (totalCents: number, qty: number) => (qty > 0 ? Math.round(totalCents / qty) : 0);

export function NfeImport({ products }: { products: Product[] }) {
  const [preview, setPreview] = useState<NfePreview | null>(null);
  const [readError, setReadError] = useState<string | null>(null);
  const [reading, startReading] = useTransition();
  const [lines, setLines] = useState<Line[]>([]);
  const [state, action, saving] = useActionState(importNfeAction, {});
  const productMap = useMemo(() => new Map(products.map((p) => [p.id, p])), [products]);
  const choices = useMemo(() => products.map((p) => ({ id: p.id, name: `${p.name} (${p.unit})` })), [products]);

  function read(form: FormData) {
    setReadError(null);
    startReading(async () => {
      const r = await readNfeAction(form);
      if (!r.ok) {
        setPreview(null);
        setReadError(r.error);
        return;
      }
      setPreview(r.preview);
      setLines(
        r.preview.nfe.items.map((it, i) => ({
          productId: r.preview.suggestions[i] ?? "novo",
          quantity: qtyInput(it.quantity),
          newName: it.description,
          newUnit: UNIT_CODES.includes(it.unit) ? it.unit : "UN",
          sellable: true,
          price: "",
        })),
      );
    });
  }

  const update = (i: number, patch: Partial<Line>) => setLines((ls) => ls.map((l, j) => (j === i ? { ...l, ...patch } : l)));

  if (!preview) {
    return (
      <Card className="max-w-xl">
        <form action={read} className="flex flex-col gap-3">
          <label className="flex flex-col gap-1 text-sm">
            <span className="font-medium text-slate-700">Arquivo XML da NF-e</span>
            <input name="xml" type="file" accept=".xml,text/xml,application/xml" required className="text-sm" />
          </label>
          <FormMessage message={readError ?? undefined} />
          <div>
            <Button disabled={reading}>{reading ? "Lendo a nota..." : "Ler a nota"}</Button>
          </div>
        </form>
      </Card>
    );
  }

  const { nfe } = preview;
  const payload = JSON.stringify({
    key: nfe.key,
    number: nfe.number,
    series: nfe.series,
    issueDate: nfe.issueDate,
    supplier: nfe.supplier,
    freightCents: preview.freightCents,
    discountCents: preview.discountCents,
    lines: lines.map((l, i) => ({
      productId: l.productId,
      quantity: qtyApi(l.quantity),
      totalCents: nfe.items[i].totalCents,
      newName: l.newName,
      newUnit: l.newUnit,
      newNcm: nfe.items[i].ncm,
      newBarcode: nfe.items[i].barcode,
      sellable: l.sellable,
      price: l.price,
    })),
  });

  return (
    <form action={action} className="flex flex-col gap-4">
      <input type="hidden" name="payload" value={payload} />
      <Card>
        <div className="grid gap-3 text-sm sm:grid-cols-2 lg:grid-cols-4">
          <div>
            <p className="text-slate-500">Fornecedor</p>
            <p className="font-medium">{nfe.supplier.tradeName ?? nfe.supplier.name}</p>
            <p className="text-xs text-slate-500">
              {preview.supplierExists ? "Já cadastrado" : "Será cadastrado"} · {nfe.supplier.document}
            </p>
          </div>
          <div>
            <p className="text-slate-500">Nota</p>
            <p className="font-medium">
              nº {nfe.number}
              {nfe.series ? ` série ${nfe.series}` : ""}
            </p>
            <p className="text-xs text-slate-500">{nfe.issueDate ? `Emitida em ${formatDate(nfe.issueDate)}` : ""}</p>
          </div>
          <div>
            <p className="text-slate-500">Frete e despesas / desconto</p>
            <p className="font-medium">
              {formatMoney(preview.freightCents)} / {formatMoney(preview.discountCents)}
            </p>
          </div>
          <div>
            <p className="text-slate-500">Total da nota</p>
            <p className="text-lg font-semibold">{formatMoney(nfe.totalCents)}</p>
          </div>
        </div>
        {nfe.excludedItems.length > 0 && (
          <div className="mt-3 rounded-md bg-amber-50 px-3 py-2 text-sm text-amber-900">
            <p className="font-medium">Itens fora do total dos produtos (indTot=0)</p>
            <p>
              Estas linhas não entram automaticamente na compra nem no estoque.
              Confira a entrega e registre separadamente o que precisar entrar no estoque.
            </p>
            <ul className="mt-2 list-disc pl-5">
              {nfe.excludedItems.map((item, index) => (
                <li key={index} className="break-words">
                  {item.description} — {item.quantity.replace(".", ",")} {item.unit} — {formatMoney(item.totalCents)}
                </li>
              ))}
            </ul>
          </div>
        )}
        {preview.warnings.map((w) => (
          <p key={w} className="mt-3 rounded-md bg-amber-50 px-3 py-2 text-sm text-amber-900">
            {w}
          </p>
        ))}
      </Card>

      {preview.duplicate ? (
        <p className="rounded-md bg-red-50 px-4 py-3 text-sm text-red-800">
          Esta nota já foi importada na{" "}
          <Link href={`/compras/${preview.duplicate.id}`} className="font-medium underline">
            compra nº {preview.duplicate.number}
          </Link>
          .
        </p>
      ) : (
        <>
          <div className="table-card">
            <table className="w-full text-left text-sm">
              <thead className="bg-slate-50 text-slate-600">
                <tr>
                  <th className="px-3 py-2">Item na nota</th>
                  <th className="px-3 py-2 text-right">Na nota</th>
                  <th className="px-3 py-2">Produto no sistema</th>
                  <th className="px-3 py-2">Entra no estoque</th>
                  <th className="px-3 py-2 text-right">Custo unitário</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 align-top">
                {nfe.items.map((it, i) => {
                  const l = lines[i];
                  if (!l) return null;
                  const isNew = l.productId === "novo";
                  const unit = isNew ? l.newUnit : (productMap.get(l.productId)?.unit ?? "");
                  const qty = qtyNumber(l.quantity);
                  return (
                    <tr key={i}>
                      <td data-main className="px-3 py-2">
                        <span className="font-medium">{it.description}</span>
                        <span className="block text-xs text-slate-500">
                          cód. {it.supplierCode || "—"}
                          {it.barcode ? ` · EAN ${it.barcode}` : ""}
                          {it.ncm ? ` · NCM ${it.ncm}` : ""}
                        </span>
                      </td>
                      <td data-label="Na nota" className="px-3 py-2 text-right whitespace-nowrap">
                        {formatQuantity(it.quantity)} {it.unit}
                        <span className="block text-xs text-slate-500">{formatMoney(it.totalCents)}</span>
                      </td>
                      <td data-wide data-label="Produto no sistema" className="min-w-64 px-3 py-2">
                        <Combobox
                          aria-label={`Produto do item ${i + 1}`}
                          options={choices}
                          pinned={NEW_PRODUCT}
                          value={l.productId}
                          onChange={(id) => update(i, { productId: id || "novo" })}
                        />
                        {isNew && (
                          <div className="mt-2 grid gap-2 sm:grid-cols-[1fr_6rem]">
                            <Input aria-label={`Nome do produto novo ${i + 1}`} value={l.newName} onChange={(e) => update(i, { newName: e.target.value })} />
                            <Select aria-label={`Unidade do produto novo ${i + 1}`} value={l.newUnit} onChange={(e) => update(i, { newUnit: e.target.value })}>
                              {UNITS.map((u) => (
                                <option key={u.code} value={u.code}>{u.code} · {u.name}</option>
                              ))}
                            </Select>
                            <label className="flex items-center gap-2 text-xs">
                              <input type="checkbox" checked={l.sellable} onChange={(e) => update(i, { sellable: e.target.checked })} />
                              Vende no PDV (desmarque para insumo)
                            </label>
                            {l.sellable && (
                              <Input
                                aria-label={`Preço de venda do item ${i + 1}`}
                                inputMode="decimal"
                                placeholder="Preço R$"
                                value={l.price}
                                onChange={(e) => update(i, { price: e.target.value })}
                              />
                            )}
                          </div>
                        )}
                      </td>
                      <td data-label="Entra no estoque" className="px-3 py-2 whitespace-nowrap">
                        <Input
                          aria-label={`Quantidade que entra no estoque do item ${i + 1}`}
                          inputMode="decimal"
                          value={l.quantity}
                          onChange={(e) => update(i, { quantity: e.target.value })}
                          className="w-24"
                        />{" "}
                        {unit && <UnitTag unit={unit} />}
                        {unit && it.unit !== unit && <span className="block text-xs text-amber-700">Nota em {it.unit}: confira a conversão</span>}
                      </td>
                      <td data-label="Custo unitário" className={cx("px-3 py-2 text-right whitespace-nowrap", qty <= 0 && "text-red-600")}>
                        {qty > 0 ? formatMoney(unitCost(it.totalCents, qty)) : "—"}
                        {unit && <span className="text-xs text-slate-500">/{unit}</span>}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          <p className="text-xs text-slate-500">
            O frete, as despesas e o desconto da nota são divididos entre os itens quando você dá entrada no estoque.
          </p>
          <FormMessage message={state.message} />
          <div className="flex gap-2">
            <Button disabled={saving}>{saving ? "Criando..." : "Criar a compra"}</Button>
            <Button type="button" variant="secondary" onClick={() => setPreview(null)} disabled={saving}>
              Outra nota
            </Button>
          </div>
        </>
      )}
    </form>
  );
}
