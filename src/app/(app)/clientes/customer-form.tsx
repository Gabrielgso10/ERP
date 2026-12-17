"use client";

import { useActionState } from "react";
import type { Customer } from "@/db/schema";
import { Button, ButtonLink, Field, FormMessage, Input, Textarea } from "@/components/ui";
import { formatDocument, formatPhone } from "@/lib/format";
import { saveCustomer } from "./actions";

export function CustomerForm({ customer }: { customer?: Customer }) {
  const [state, action, pending] = useActionState(saveCustomer.bind(null, customer?.id ?? null), {});
  const v = (k: string, d?: string | number | null) => state.values?.[k] ?? (d == null ? "" : String(d));
  const e = state.errors ?? {};
  return (
    <form action={action} className="grid max-w-3xl gap-4 md:grid-cols-6">
      <div className="md:col-span-6">
        <FormMessage message={state.message} ok={state.ok} />
      </div>
      <Field label="Nome *" name="name" error={e.name} className="md:col-span-4">
        <Input name="name" defaultValue={v("name", customer?.name)} required />
      </Field>
      <Field label="CPF/CNPJ" name="document" error={e.document} className="md:col-span-2">
        <Input name="document" defaultValue={v("document", formatDocument(customer?.document))} />
      </Field>
      <Field label="Telefone / WhatsApp" name="phone" error={e.phone} className="md:col-span-2">
        <Input name="phone" type="tel" defaultValue={v("phone", formatPhone(customer?.phone))} />
      </Field>
      <Field label="E-mail" name="email" error={e.email} className="md:col-span-2">
        <Input name="email" type="email" defaultValue={v("email", customer?.email ?? "")} />
      </Field>
      <Field label="Aniversário" name="birthDate" error={e.birthDate} className="md:col-span-2">
        <Input name="birthDate" type="date" defaultValue={v("birthDate", customer?.birthDate ?? "")} />
      </Field>
      <Field label="CEP" name="zipCode" error={e.zipCode} className="md:col-span-2">
        <Input name="zipCode" defaultValue={v("zipCode", customer?.zipCode ?? "")} />
      </Field>
      <Field label="Rua" name="street" error={e.street} className="md:col-span-3">
        <Input name="street" defaultValue={v("street", customer?.street ?? "")} />
      </Field>
      <Field label="Número" name="number" error={e.number} className="md:col-span-1">
        <Input name="number" defaultValue={v("number", customer?.number ?? "")} />
      </Field>
      <Field label="Bairro" name="district" error={e.district} className="md:col-span-2">
        <Input name="district" defaultValue={v("district", customer?.district ?? "")} />
      </Field>
      <Field label="Cidade" name="city" error={e.city} className="md:col-span-3">
        <Input name="city" defaultValue={v("city", customer?.city ?? "")} />
      </Field>
      <Field label="UF" name="state" error={e.state} className="md:col-span-1">
        <Input name="state" maxLength={2} defaultValue={v("state", customer?.state ?? "")} />
      </Field>
      <Field label="Observações" name="notes" error={e.notes} className="md:col-span-6">
        <Textarea name="notes" rows={3} defaultValue={v("notes", customer?.notes ?? "")} />
      </Field>
      <label className="flex items-center gap-2 text-sm md:col-span-6">
        <input type="checkbox" name="active" defaultChecked={state.values ? state.values.active === "on" : customer?.active ?? true} /> Ativo
      </label>
      <div className="flex gap-2 md:col-span-6">
        <Button disabled={pending}>{pending ? "Salvando..." : "Salvar"}</Button>
        <ButtonLink href="/clientes" variant="secondary">
          Cancelar
        </ButtonLink>
      </div>
    </form>
  );
}
