"use client";

import { useActionState, useTransition } from "react";
import { Button, Field, FormMessage, Input, Select } from "@/components/ui";
import { centsToInput, todayISO } from "@/lib/format";
import { PAYMENT_METHODS } from "@/lib/sales";
import { deleteEntry, reopenEntry, settleEntry } from "./actions";

export function SettleForm({ id, amountCents, isPay }: { id: string; amountCents: number; isPay: boolean }) {
  const [state, action, pending] = useActionState(settleEntry.bind(null, id), {});
  const e = state.errors ?? {};
  return (
    <form action={action} className="grid gap-3 sm:grid-cols-3">
      <div className="sm:col-span-3">
        <FormMessage message={state.message} ok={state.ok} />
      </div>
      <Field label={isPay ? "Pago em" : "Recebido em"} name="paidDate" error={e.paidDate}>
        <Input type="date" name="paidDate" defaultValue={state.values?.paidDate ?? todayISO()} required />
      </Field>
      <Field label="Valor (R$)" name="paidAmount" error={e.paidAmount} hint="Com juros ou desconto, ajuste aqui.">
        <Input name="paidAmount" inputMode="decimal" defaultValue={state.values?.paidAmount ?? centsToInput(amountCents)} required />
      </Field>
      <Field label="Forma" name="paymentMethod">
        <Select name="paymentMethod" defaultValue={state.values?.paymentMethod ?? ""}>
          <option value="">—</option>
          {PAYMENT_METHODS.map((m) => (
            <option key={m.value} value={m.value}>
              {m.label}
            </option>
          ))}
        </Select>
      </Field>
      <div className="sm:col-span-3">
        <Button disabled={pending}>{pending ? "Salvando..." : isPay ? "Registrar pagamento" : "Registrar recebimento"}</Button>
      </div>
    </form>
  );
}

export function ReopenButton({ id }: { id: string }) {
  const [pending, start] = useTransition();
  return (
    <Button
      type="button"
      variant="secondary"
      disabled={pending}
      onClick={() => {
        if (window.confirm("Desfazer a baixa? A conta volta a ficar em aberto.")) start(() => reopenEntry(id));
      }}
    >
      {pending ? "..." : "Desfazer baixa"}
    </Button>
  );
}

export function DeleteEntryButtons({ id, hasNext }: { id: string; hasNext: boolean }) {
  const [pending, start] = useTransition();
  const run = (scope: "esta" | "seguintes") => {
    const msg = scope === "esta" ? "Excluir esta conta?" : "Excluir esta e as próximas parcelas em aberto?";
    if (window.confirm(`${msg} Essa ação não pode ser desfeita.`)) start(() => deleteEntry(id, scope));
  };
  return (
    <div className="flex flex-wrap gap-2">
      <Button type="button" variant="danger" disabled={pending} onClick={() => run("esta")}>
        Excluir
      </Button>
      {hasNext && (
        <Button type="button" variant="danger" disabled={pending} onClick={() => run("seguintes")}>
          Excluir esta e as próximas
        </Button>
      )}
    </div>
  );
}
