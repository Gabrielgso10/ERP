"use client";

import { useActionState } from "react";
import type { Product } from "@/db/schema";
import { Button, ButtonLink, Field, FormMessage, Input, Select } from "@/components/ui";
import { centsToInput } from "@/lib/format";
import { saveProduct } from "./actions";

const UNITS = ["UN", "KG", "G", "L", "ML", "CX", "PCT", "DZ"];

const qty = (v?: string) => (v == null ? "" : String(Number(v)).replace(".", ","));

export function ProductForm({ product, categories = [] }: { product?: Product; categories?: string[] }) {
  const [state, action, pending] = useActionState(saveProduct.bind(null, product?.id ?? null), {});
  const v = (k: string, d?: string | number | null) => state.values?.[k] ?? (d == null ? "" : String(d));
  const e = state.errors ?? {};
  return (
    <form action={action} className="grid max-w-3xl gap-4 md:grid-cols-6">
      <div className="md:col-span-6">
        <FormMessage message={state.message} ok={state.ok} />
      </div>
      <Field label="Nome *" name="name" error={e.name} className="md:col-span-4">
        <Input name="name" defaultValue={v("name", product?.name)} required />
      </Field>
      <Field label="Unidade" name="unit" error={e.unit} className="md:col-span-2">
        <Select name="unit" defaultValue={v("unit", product?.unit ?? "UN")}>
          {UNITS.map((u) => (
            <option key={u}>{u}</option>
          ))}
        </Select>
      </Field>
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
      <Field label="Preço de venda (R$)" name="price" error={e.price} className="md:col-span-3">
        <Input name="price" inputMode="decimal" placeholder="0,00" defaultValue={v("price", product ? centsToInput(product.priceCents) : "")} />
      </Field>
      <Field label="Custo (R$)" name="cost" error={e.cost} className="md:col-span-3">
        <Input name="cost" inputMode="decimal" placeholder="0,00" defaultValue={v("cost", product ? centsToInput(product.costCents) : "")} />
      </Field>
      <Field label="Estoque atual" name="stockQty" error={e.stockQty} className="md:col-span-2">
        <Input name="stockQty" inputMode="decimal" defaultValue={v("stockQty", qty(product?.stockQty))} />
      </Field>
      <Field label="Estoque mínimo" name="minStock" error={e.minStock} hint="Avisa no painel quando chegar nele" className="md:col-span-2">
        <Input name="minStock" inputMode="decimal" defaultValue={v("minStock", qty(product?.minStock))} />
      </Field>
      <Field label="NCM" name="ncm" error={e.ncm} hint="8 dígitos, usado na nota fiscal" className="md:col-span-2">
        <Input name="ncm" inputMode="numeric" maxLength={8} defaultValue={v("ncm", product?.ncm ?? "")} />
      </Field>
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
