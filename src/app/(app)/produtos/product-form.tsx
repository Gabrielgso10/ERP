"use client";

import { useActionState, useRef } from "react";
import type { Product } from "@/db/schema";
import { Button, ButtonLink, Field, FormMessage, Input, Select } from "@/components/ui";
import { setFieldValue, useScanner } from "@/components/use-scanner";
import { centsToInput } from "@/lib/format";
import { saveProduct } from "./actions";

const UNITS = ["UN", "KG", "G", "L", "ML", "CX", "PCT", "DZ"];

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
  return (
    <form ref={formRef} action={action} className="grid max-w-3xl content-start gap-4 md:grid-cols-6">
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
      {showCost && <Field label="Custo (R$)" name="cost" error={e.cost} hint={product ? "Custo médio: as compras e a produção atualizam sozinhas" : undefined} className="md:col-span-3">
        <Input name="cost" inputMode="decimal" placeholder="0,00" defaultValue={v("cost", product?.costCents != null ? centsToInput(product.costCents) : "")} />
      </Field>}
      {product ? (
        <div className="flex flex-col gap-1 md:col-span-2">
          <span className="text-sm font-medium text-slate-700">Estoque atual</span>
          <p className="rounded-md border border-slate-200 bg-slate-50 px-3 py-2 text-sm">
            {qty(product.stockQty)} {product.unit}
          </p>
          <p className="text-xs text-slate-500">Muda por venda, compra, produção, ajuste ou inventário</p>
        </div>
      ) : canSetStock && (
        <Field label="Estoque inicial" name="stockQty" error={e.stockQty} className="md:col-span-2">
          <Input name="stockQty" inputMode="decimal" defaultValue={v("stockQty", "")} />
        </Field>
      )}
      <Field label="Estoque mínimo" name="minStock" error={e.minStock} hint="Avisa no painel quando chegar nele" className="md:col-span-2">
        <Input name="minStock" inputMode="decimal" defaultValue={v("minStock", qty(product?.minStock))} />
      </Field>
      <Field label="NCM" name="ncm" error={e.ncm} hint="8 dígitos, usado na nota fiscal" className="md:col-span-2">
        <Input name="ncm" inputMode="numeric" maxLength={8} defaultValue={v("ncm", product?.ncm ?? "")} />
      </Field>
      <Field label="CFOP" name="cfop" error={e.cfop} hint="Vazio = padrão da empresa" className="md:col-span-2">
        <Input name="cfop" inputMode="numeric" maxLength={4} defaultValue={v("cfop", product?.cfop ?? "")} />
      </Field>
      <Field label="CSOSN" name="csosn" error={e.csosn} hint="Vazio = padrão da empresa" className="md:col-span-2">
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
