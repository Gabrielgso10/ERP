"use client";

import { useActionState, useMemo, useState } from "react";
import { Button, ButtonLink, Card, Field, FormMessage, Input } from "@/components/ui";
import { UnitTag } from "@/components/quantity";
import { formatMoney, formatQuantity, parseQuantity } from "@/lib/format";
import { formatPct, lineCents, margin, priceForMargin, recipeCost } from "@/lib/stock";
import { saveRecipeAction } from "./actions";

export type Ingredient = { id: string; name: string; unit: string; costCents: number; sellable: boolean };
type Row = { key: number; ingredientId: string; quantity: string };

const qtyInput = (q: string) => String(Number(q)).replace(".", ",");

export function RecipeForm({
  product,
  ingredients,
  initial,
}: {
  product: { id: string; name: string; unit: string; priceCents: number };
  ingredients: Ingredient[];
  initial: { recipeYield: string | null; items: { ingredientId: string; quantity: string }[] };
}) {
  const [state, action, pending] = useActionState(saveRecipeAction.bind(null, product.id), {});
  const map = useMemo(() => new Map(ingredients.map((i) => [i.id, i])), [ingredients]);
  const [recipeYield, setRecipeYield] = useState(initial.recipeYield ? qtyInput(initial.recipeYield) : "");
  const [nextKey, setNextKey] = useState(initial.items.length + 1);
  const [rows, setRows] = useState<Row[]>(
    initial.items.length
      ? initial.items.map((i, k) => ({ key: k, ingredientId: i.ingredientId, quantity: qtyInput(i.quantity) }))
      : [{ key: 0, ingredientId: "", quantity: "" }],
  );
  const update = (key: number, patch: Partial<Row>) => setRows((rs) => rs.map((r) => (r.key === key ? { ...r, ...patch } : r)));

  const lines = rows
    .map((r) => ({ r, ing: map.get(r.ingredientId), q: parseQuantity(r.quantity) }))
    .filter((x) => x.ing && x.q)
    .map((x) => ({ quantity: x.q!, costCents: x.ing!.costCents }));
  const y = parseQuantity(recipeYield);
  const cost = recipeCost(lines, y);
  const mg = margin(product.priceCents, cost.unitCostCents);
  const suggested = priceForMargin(cost.unitCostCents, 60);

  const payload = JSON.stringify({
    recipeYield,
    items: rows.filter((r) => r.ingredientId || r.quantity).map((r) => ({ ingredientId: r.ingredientId, quantity: r.quantity })),
  });
  const inputs = ingredients.filter((i) => !i.sellable);
  const others = ingredients.filter((i) => i.sellable);

  return (
    <form action={action} className="grid gap-6 xl:grid-cols-[1fr_22rem]">
      <input type="hidden" name="payload" value={payload} />
      <div className="space-y-4">
        <FormMessage message={state.message} ok={state.ok} />
        <Field label={`Uma receita rende quanto? (${product.unit})`} name="recipeYield" hint={`Ex.: 1,6 ${product.unit} de ${product.name}`}>
          <Input name="recipeYield" inputMode="decimal" className="max-w-48" value={recipeYield} onChange={(e) => setRecipeYield(e.target.value)} required />
        </Field>
        <Card className="p-0">
          <table className="w-full text-left text-sm">
            <thead className="bg-slate-50 text-slate-600">
              <tr>
                <th className="px-3 py-2">Insumo</th>
                <th className="w-40 px-3 py-2">Quantidade na receita</th>
                <th className="w-28 px-3 py-2 text-right">Custo</th>
                <th className="w-10 px-3 py-2" />
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {rows.map((r) => {
                const ing = map.get(r.ingredientId);
                const q = parseQuantity(r.quantity);
                return (
                  <tr key={r.key}>
                    <td className="px-3 py-2">
                      <select
                        aria-label="Insumo"
                        className="w-full rounded-md border border-slate-300 bg-white px-2 py-2 text-sm"
                        value={r.ingredientId}
                        onChange={(e) => update(r.key, { ingredientId: e.target.value })}
                      >
                        <option value="">Escolha o insumo...</option>
                        <optgroup label="Insumos">
                          {inputs.map((x) => (
                            <option key={x.id} value={x.id}>
                              {x.name} ({x.unit})
                            </option>
                          ))}
                        </optgroup>
                        {others.length > 0 && (
                          <optgroup label="Outros produtos">
                            {others.map((x) => (
                              <option key={x.id} value={x.id}>
                                {x.name} ({x.unit})
                              </option>
                            ))}
                          </optgroup>
                        )}
                      </select>
                      {ing && <p className="mt-1 text-xs text-slate-500">Custo médio: {formatMoney(ing.costCents)} por {ing.unit}</p>}
                    </td>
                    <td className="px-3 py-2 align-top">
                      <div className="flex items-center gap-1">
                        <Input aria-label="Quantidade" inputMode="decimal" className="w-full" value={r.quantity} onChange={(e) => update(r.key, { quantity: e.target.value })} />
                        {ing && <UnitTag unit={ing.unit} />}
                      </div>
                      {ing && ["KG", "L"].includes(ing.unit) && q && Number(q) < 1 && (
                        <p className="mt-1 text-xs text-slate-500">= {formatQuantity(Number(q) * 1000)} {ing.unit === "KG" ? "g" : "ml"}</p>
                      )}
                    </td>
                    <td className="px-3 py-2 text-right align-top tabular-nums">{ing && q ? formatMoney(lineCents(q, ing.costCents)) : ""}</td>
                    <td className="px-3 py-2 align-top">
                      <button
                        type="button"
                        aria-label="Remover insumo"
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
          <div className="border-t border-slate-100 p-3">
            <Button
              type="button"
              variant="secondary"
              onClick={() => {
                setRows((rs) => [...rs, { key: nextKey, ingredientId: "", quantity: "" }]);
                setNextKey((k) => k + 1);
              }}
            >
              + Adicionar insumo
            </Button>
          </div>
        </Card>
        <p className="text-xs text-slate-500">
          A quantidade é na unidade do insumo: farinha em KG (0,250 = 250 g), ovos em UN. O custo usa o custo médio atual de cada insumo, que
          as compras atualizam sozinhas.
        </p>
        <div className="flex gap-2">
          <Button disabled={pending}>{pending ? "Salvando..." : "Salvar ficha técnica"}</Button>
          <ButtonLink href={`/produtos/${product.id}`} variant="secondary">
            Voltar
          </ButtonLink>
        </div>
      </div>
      <Card className="h-fit">
        <h2 className="mb-3 font-semibold">Custo e margem</h2>
        <dl className="grid grid-cols-2 gap-2 text-sm">
          <dt className="text-slate-500">Custo da receita</dt>
          <dd className="text-right">{formatMoney(cost.batchCostCents)}</dd>
          <dt className="text-slate-500">Custo por {product.unit}</dt>
          <dd className="text-right font-medium">{formatMoney(cost.unitCostCents)}</dd>
          <dt className="text-slate-500">Preço de venda</dt>
          <dd className="text-right">{formatMoney(product.priceCents)}</dd>
          <dt className="text-slate-500">Lucro por {product.unit}</dt>
          <dd className={`text-right font-medium ${mg.profitCents < 0 ? "text-red-600" : "text-success-700"}`}>{formatMoney(mg.profitCents)}</dd>
          <dt className="text-slate-500">Margem</dt>
          <dd className="text-right">{formatPct(mg.marginPct)}</dd>
          <dt className="text-slate-500">Markup</dt>
          <dd className="text-right">{formatPct(mg.markupPct)}</dd>
        </dl>
        {suggested != null && cost.unitCostCents > 0 && (
          <p className="mt-3 text-xs text-slate-500">Para 60% de margem, o preço seria {formatMoney(suggested)} por {product.unit}.</p>
        )}
      </Card>
    </form>
  );
}
