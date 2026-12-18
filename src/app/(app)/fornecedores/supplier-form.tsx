"use client";

import { useActionState } from "react";
import type { Supplier } from "@/db/schema";
import { Button, ButtonLink, Field, FormMessage, Input, Textarea } from "@/components/ui";
import { formatDocument, formatPhone } from "@/lib/format";
import { saveSupplier } from "./actions";

export function SupplierForm({ supplier }: { supplier?: Supplier }) {
  const [state, action, pending] = useActionState(saveSupplier.bind(null, supplier?.id ?? null), {});
  const v = (k: string, d?: string | null) => state.values?.[k] ?? d ?? "";
  const e = state.errors ?? {};
  return (
    <form action={action} className="grid max-w-3xl content-start gap-4 md:grid-cols-6">
      <div className="md:col-span-6">
        <FormMessage message={state.message} ok={state.ok} />
      </div>
      <Field label="Nome / razão social *" name="name" error={e.name} className="md:col-span-4">
        <Input name="name" defaultValue={v("name", supplier?.name)} required />
      </Field>
      <Field label="CNPJ ou CPF" name="document" error={e.document} className="md:col-span-2">
        <Input name="document" defaultValue={v("document", supplier?.document ? formatDocument(supplier.document) : "")} />
      </Field>
      <Field label="Contato (vendedor)" name="contactName" error={e.contactName} className="md:col-span-2">
        <Input name="contactName" defaultValue={v("contactName", supplier?.contactName)} />
      </Field>
      <Field label="Telefone / WhatsApp" name="phone" error={e.phone} className="md:col-span-2">
        <Input name="phone" inputMode="tel" defaultValue={v("phone", supplier?.phone ? formatPhone(supplier.phone) : "")} />
      </Field>
      <Field label="E-mail" name="email" error={e.email} className="md:col-span-2">
        <Input name="email" type="email" defaultValue={v("email", supplier?.email)} />
      </Field>
      <Field label="Observações" name="notes" error={e.notes} hint="Dia de entrega, pedido mínimo, condições..." className="md:col-span-6">
        <Textarea name="notes" rows={3} defaultValue={v("notes", supplier?.notes)} />
      </Field>
      <label className="flex items-center gap-2 text-sm md:col-span-6">
        <input type="checkbox" name="active" defaultChecked={state.values ? state.values.active === "on" : (supplier?.active ?? true)} /> Ativo
      </label>
      <div className="flex gap-2 md:col-span-6">
        <Button disabled={pending}>{pending ? "Salvando..." : "Salvar"}</Button>
        <ButtonLink href="/fornecedores" variant="secondary">
          Cancelar
        </ButtonLink>
      </div>
    </form>
  );
}
