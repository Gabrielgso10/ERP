"use client";

import { useActionState } from "react";
import type { Service } from "@/db/schema";
import { Button, ButtonLink, Field, FormMessage, Input } from "@/components/ui";
import { centsToInput } from "@/lib/format";
import { saveService } from "./actions";

export function ServiceForm({ service, categories = [] }: { service?: Service; categories?: string[] }) {
  const [state, action, pending] = useActionState(saveService.bind(null, service?.id ?? null), {});
  const v = (k: string, d?: string | number | null) => state.values?.[k] ?? (d == null ? "" : String(d));
  const e = state.errors ?? {};
  return (
    <form action={action} className="grid max-w-3xl gap-4 md:grid-cols-6">
      <div className="md:col-span-6">
        <FormMessage message={state.message} ok={state.ok} />
      </div>
      <Field label="Nome *" name="name" error={e.name} className="md:col-span-6">
        <Input name="name" defaultValue={v("name", service?.name)} required />
      </Field>
      <Field label="Categoria" name="category" error={e.category} hint="Escolha da lista ou digite uma nova" className="md:col-span-6">
        <Input name="category" list="servico-categories" autoComplete="off" defaultValue={v("category", service?.category ?? "")} />
        <datalist id="servico-categories">
          {categories.map((c) => (
            <option key={c} value={c} />
          ))}
        </datalist>
      </Field>
      <Field label="Preço (R$)" name="price" error={e.price} className="md:col-span-2">
        <Input name="price" inputMode="decimal" placeholder="0,00" defaultValue={v("price", service ? centsToInput(service.priceCents) : "")} />
      </Field>
      <Field label="Duração (minutos)" name="durationMin" error={e.durationMin} className="md:col-span-2">
        <Input name="durationMin" type="number" min={0} step={5} defaultValue={v("durationMin", service?.durationMin ?? 30)} />
      </Field>
      <Field
        label="Código de tributação (NFS-e)"
        name="serviceCode"
        error={e.serviceCode}
        hint="6 dígitos. Vazio = padrão da empresa"
        className="md:col-span-2"
      >
        <Input name="serviceCode" defaultValue={v("serviceCode", service?.serviceCode ?? "")} />
      </Field>
      <label className="flex items-center gap-2 text-sm md:col-span-6">
        <input type="checkbox" name="active" defaultChecked={state.values ? state.values.active === "on" : service?.active ?? true} /> Ativo
      </label>
      <div className="flex gap-2 md:col-span-6">
        <Button disabled={pending}>{pending ? "Salvando..." : "Salvar"}</Button>
        <ButtonLink href="/servicos" variant="secondary">
          Cancelar
        </ButtonLink>
      </div>
    </form>
  );
}
