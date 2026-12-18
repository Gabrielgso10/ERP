"use client";

import { useActionState, useState } from "react";
import { Button, ButtonLink, Card, Field, FormMessage, Input, Select } from "@/components/ui";
import { formatMoney, formatQuantity, parseQuantity } from "@/lib/format";
import { fromMilli, lineCents, scaleRecipe, toMilli } from "@/lib/stock";
import { produceAction } from "../actions";

export type RecipeOption = {
  id: string;
  name: string;
  unit: string;
  recipeYield: string;
  items: { ingredientId: string; name: string; unit: string; quantity: string; stockQty: string; costCents: number }[];
};

export function ProductionForm({ recipes, initialProductId, showCost }: { recipes: RecipeOption[]; initialProductId: string; showCost: boolean }) {
  const [state, action, pending] = useActionState(produceAction, {});
  const v = state.values ?? {};
  const [productId, setProductId] = useState(v.productId ?? initialProductId);
  const [batches, setBatches] = useState(v.batches ?? "1");
  const recipe = recipes.find((r) => r.id === productId);
  const b = parseQuantity(batches);
  const lines = recipe && b ? scaleRecipe(recipe.items, b) : [];
  const expected = recipe && b ? fromMilli(Math.round((toMilli(recipe.recipeYield) * toMilli(b)) / 1000)) : null;
  const total = lines.reduce((a, l) => a + lineCents(l.consumed, l.costCents), 0);
  const short = lines.filter((l) => toMilli(l.stockQty) < toMilli(l.consumed));

  return (
    <form action={action} className="grid max-w-5xl gap-6 lg:grid-cols-[1fr_22rem]">
      <div className="space-y-4">
        <FormMessage message={state.message} ok={state.ok} />
        <Field label="Produto" name="productId">
          <Select name="productId" value={productId} onChange={(e) => setProductId(e.target.value)} required>
            <option value="">Escolha...</option>
            {recipes.map((r) => (
              <option key={r.id} value={r.id}>
                {r.name}
              </option>
            ))}
          </Select>
        </Field>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Quantas receitas?" name="batches" hint="Pode ser fração: 0,5 = meia receita">
            <Input name="batches" inputMode="decimal" value={batches} onChange={(e) => setBatches(e.target.value)} required />
          </Field>
          <Field
            label={`Quanto saiu de fato (${recipe?.unit ?? ""})`}
            name="quantity"
            hint={expected ? `Em branco = ${formatQuantity(expected)} ${recipe?.unit} (rendimento da receita)` : "Em branco = rendimento da receita"}
          >
            <Input name="quantity" inputMode="decimal" defaultValue={v.quantity ?? ""} />
          </Field>
        </div>
        <Field label="Observação" name="notes">
          <Input name="notes" defaultValue={v.notes ?? ""} placeholder="Ex.: fornada da manhã" />
        </Field>
        <div className="flex gap-2">
          <Button disabled={pending || !recipe}>{pending ? "Registrando..." : "Registrar produção"}</Button>
          <ButtonLink href="/producao" variant="secondary">
            Cancelar
          </ButtonLink>
        </div>
      </div>
      <Card className="h-fit">
        <h2 className="mb-3 font-semibold">Vai sair do estoque</h2>
        {lines.length === 0 ? (
          <p className="text-sm text-slate-500">Escolha o produto e a quantidade.</p>
        ) : (
          <ul className="divide-y divide-slate-100 text-sm">
            {lines.map((l) => {
              const low = toMilli(l.stockQty) < toMilli(l.consumed);
              return (
                <li key={l.ingredientId} className="flex justify-between gap-2 py-2">
                  <span>
                    {l.name}
                    <span className={`block text-xs ${low ? "text-red-600" : "text-slate-500"}`}>
                      tem {formatQuantity(l.stockQty)} {l.unit}
                    </span>
                  </span>
                  <span className="text-right">
                    −{formatQuantity(l.consumed)} {l.unit}
                    {showCost && <span className="block text-xs text-slate-500">{formatMoney(lineCents(l.consumed, l.costCents))}</span>}
                  </span>
                </li>
              );
            })}
          </ul>
        )}
        {showCost && lines.length > 0 && (
          <p className="mt-3 border-t border-slate-100 pt-3 text-sm">
            Custo estimado: <strong>{formatMoney(total)}</strong>
            {expected && toMilli(expected) > 0 && (
              <span className="text-slate-500">
                {" "}
                ({formatMoney(Math.round((total * 1000) / toMilli(expected)))}/{recipe?.unit})
              </span>
            )}
          </p>
        )}
        {short.length > 0 && (
          <p className="mt-3 rounded-md bg-amber-50 px-3 py-2 text-xs text-amber-900">
            {short.length} insumo(s) vão ficar negativos. Dá para registrar assim mesmo e lançar a compra depois.
          </p>
        )}
      </Card>
    </form>
  );
}
