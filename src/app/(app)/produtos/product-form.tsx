"use client";

import { CSOSN_ACEITOS } from "@/lib/fiscal/csosn";
import { useActionState, useRef, useState } from "react";
import type { Product } from "@/db/schema";
import { Button, ButtonLink, Field, FormMessage, Input } from "@/components/ui";
import { Qty, QtyInput } from "@/components/quantity";
import { setFieldValue, useScanner } from "@/components/use-scanner";
import { centsToInput, formatQuantity } from "@/lib/format";
import { UNIT_CODES, UNITS, unitName } from "@/lib/units";
import { saveProduct } from "./actions";

const qty = (v?: string) => (v == null ? "" : String(Number(v)).replace(".", ","));

type FormProduct = Omit<Product, "costCents"> & { costCents: number | null };

export function ProductForm({ product, categories = [], showCost, canSetStock = false }: { product?: FormProduct; categories?: string[]; showCost: boolean; canSetStock?: boolean }) {
  const [state, action, pending] = useActionState(saveProduct.bind(null, product?.id ?? null), {});
  const v = (k: string, d?: string | number | null) => state.values?.[k] ?? (d == null ? "" : String(d));
  const e = state.errors ?? {};
  // O código lido entra no campo certo, esteja o cursor onde estiver, e o Enter do leitor não salva o cadastro pela metade.
  const formRef = useRef<HTMLFormElement>(null);
  useScanner((code) => {
    const input = formRef.current?.elements.namedItem(/^\d+$/.test(code) ? "barcode" : "sku");
    if (!(input instanceof HTMLInputElement)) return;
    setFieldValue(input, code);
    input.focus();
  });
  const savedUnit = v("unit", product?.unit ?? "UN");
  const [unit, setUnit] = useState(savedUnit);
  // Unidade fora da lista (veio do XML de um fornecedor) continua disponível, para salvar não trocar sozinho.
  const units = product && !UNIT_CODES.includes(product.unit) ? [...UNITS, { code: product.unit, name: "Atual" }] : UNITS;
  const unitChanged = product != null && unit !== product.unit;
  return (
    <form ref={formRef} action={action} className="grid max-w-3xl content-start gap-4 md:grid-cols-6">
      <div className="md:col-span-6">
        <FormMessage message={state.message} ok={state.ok} />
      </div>
      <Field label="Nome *" name="name" error={e.name} className="md:col-span-6">
        <Input name="name" defaultValue={v("name", product?.name)} required />
      </Field>
      <fieldset className="md:col-span-6">
        <legend className="text-sm font-medium text-slate-700">Unidade de medida *</legend>
        <p className="mb-2 text-xs text-slate-500">Como você conta, compra e vende este produto. Preço, custo e estoque usam esta unidade.</p>
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
          {units.map((u) => (
            <label
              key={u.code}
              className="flex min-h-11 cursor-pointer items-center gap-2 rounded-md border border-slate-300 bg-white px-3 py-2 text-sm shadow-sm transition-colors hover:border-slate-400 has-checked:border-emerald-600 has-checked:bg-emerald-50 has-checked:ring-1 has-checked:ring-emerald-600 has-focus-visible:ring-4 has-focus-visible:ring-emerald-600/30"
            >
              <input type="radio" name="unit" value={u.code} defaultChecked={savedUnit === u.code} onChange={() => setUnit(u.code)} className="accent-emerald-600" />
              <span className="font-semibold text-slate-900">{u.code}</span>
              <span className="text-slate-600">{u.name}</span>
            </label>
          ))}
        </div>
        {e.unit && <p className="mt-1 text-xs text-red-600">{e.unit}</p>}
        {unitChanged && (
          <p role="status" className="mt-2 animate-rise rounded-md bg-amber-50 px-3 py-2 text-sm text-amber-900">
            O sistema não converte os números: {formatQuantity(product.stockQty)} {product.unit} em estoque passam a valer {formatQuantity(product.stockQty)} {unit}. Confira
            preço, custo e estoque mínimo e, depois de salvar, ajuste o estoque.
          </p>
        )}
      </fieldset>
      <Field label="Categoria" name="category" error={e.category} hint="Escolha da lista ou digite uma nova" className="md:col-span-6">
        <Input name="category" list="produto-categories" autoComplete="off" defaultValue={v("category", product?.category ?? "")} />
        <datalist id="produto-categories">
          {categories.map((c) => (
            <option key={c} value={c} />
          ))}
        </datalist>
      </Field>
      <Field label="Código interno (SKU)" name="sku" error={e.sku} className="md:col-span-3">
        <Input name="sku" defaultValue={v("sku", product?.sku ?? "")} />
      </Field>
      <Field label="Código de barras (EAN)" name="barcode" error={e.barcode} className="md:col-span-3">
        <Input name="barcode" inputMode="numeric" defaultValue={v("barcode", product?.barcode ?? "")} />
      </Field>
      <Field label={`Preço de venda por ${unitName(unit).toLowerCase()} (R$)`} name="price" error={e.price} className="md:col-span-3">
        <Input name="price" inputMode="decimal" placeholder="0,00" defaultValue={v("price", product ? centsToInput(product.priceCents) : "")} />
      </Field>
      {showCost && <Field label={`Custo por ${unitName(unit).toLowerCase()} (R$)`} name="cost" error={e.cost} hint={product ? "Custo médio: as compras e a produção atualizam sozinhas" : undefined} className="md:col-span-3">
        <Input name="cost" inputMode="decimal" placeholder="0,00" defaultValue={v("cost", product?.costCents != null ? centsToInput(product.costCents) : "")} />
      </Field>}
      {product ? (
        <div className="flex flex-col gap-1 md:col-span-2">
          <span className="text-sm font-medium text-slate-700">Estoque atual</span>
          <p className="rounded-md border border-slate-200 bg-slate-50 px-3 py-2 text-sm">
            <Qty value={product.stockQty} unit={product.unit} className="text-base font-semibold" />
          </p>
          <p className="text-xs text-slate-500">Muda por venda, compra, produção, ajuste ou inventário</p>
        </div>
      ) : canSetStock && (
        <Field label="Estoque inicial" name="stockQty" error={e.stockQty} className="md:col-span-2">
          <QtyInput name="stockQty" unit={unit} defaultValue={v("stockQty", "")} />
        </Field>
      )}
      <Field label="Estoque mínimo" name="minStock" error={e.minStock} hint="Avisa no painel quando chegar nele" className="md:col-span-2">
        <QtyInput name="minStock" unit={unit} defaultValue={v("minStock", qty(product?.minStock))} />
      </Field>
      <Field label="NCM" name="ncm" error={e.ncm} hint="8 dígitos, usado na nota fiscal" className="md:col-span-2">
        <Input name="ncm" inputMode="numeric" maxLength={8} defaultValue={v("ncm", product?.ncm ?? "")} />
      </Field>
      <Field label="CFOP" name="cfop" error={e.cfop} hint="Vazio = padrão da empresa" className="md:col-span-2">
        <Input name="cfop" inputMode="numeric" maxLength={4} defaultValue={v("cfop", product?.cfop ?? "")} />
      </Field>
      <Field label="CSOSN" name="csosn" error={e.csosn} hint={`Códigos aceitos: ${CSOSN_ACEITOS}. Em branco, usa o padrão da empresa.`} className="md:col-span-2">
        <Input name="csosn" inputMode="numeric" maxLength={3} defaultValue={v("csosn", product?.csosn ?? "")} />
      </Field>
      <label className="flex items-center gap-2 text-sm md:col-span-6">
        <input type="checkbox" name="sellable" defaultChecked={state.values ? state.values.sellable === "on" : (product?.sellable ?? true)} /> Vende no
        PDV <span className="text-slate-500">(desmarque para insumos como farinha, ovos e embalagens)</span>
      </label>
      <label className="flex items-center gap-2 text-sm md:col-span-6">
        <input type="checkbox" name="active" defaultChecked={state.values ? state.values.active === "on" : product?.active ?? true} /> Ativo
      </label>
      <div className="flex gap-2 md:col-span-6">
        <Button disabled={pending}>{pending ? "Salvando..." : "Salvar"}</Button>
        <ButtonLink href="/produtos" variant="secondary">
          Cancelar
        </ButtonLink>
      </div>
    </form>
  );
}
