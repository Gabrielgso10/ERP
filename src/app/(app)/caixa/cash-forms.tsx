"use client";

import { useActionState } from "react";
import { confirmSubmit } from "@/components/confirm";
import { Button, Field, FormMessage, Input, Select } from "@/components/ui";
import { addCashMovement, closeCash, openCash, undoCashMovement } from "./actions";

export function OpenCashForm() {
  const [state, action, pending] = useActionState(openCash, {});
  return (
    <form action={action} className="flex flex-wrap items-end gap-3">
      <Field label="Dinheiro na gaveta para troco (R$)" name="opening" error={state.errors?.opening}>
        <Input name="opening" inputMode="decimal" placeholder="0,00" defaultValue={state.values?.opening} />
      </Field>
      <Button disabled={pending}>{pending ? "Abrindo..." : "Abrir caixa"}</Button>
      <div className="w-full">
        <FormMessage message={state.message} ok={state.ok} />
      </div>
    </form>
  );
}

export function CashMovementForm() {
  const [state, action, pending] = useActionState(addCashMovement, {});
  return (
    <form action={action} className="grid gap-3 sm:grid-cols-4">
      <Field label="Tipo" name="type">
        <Select name="type" defaultValue={state.values?.type ?? "sangria"}>
          <option value="sangria">Sangria (retirada)</option>
          <option value="suprimento">Suprimento (entrada)</option>
        </Select>
      </Field>
      <Field label="Valor (R$)" name="amount" error={state.errors?.amount}>
        <Input name="amount" inputMode="decimal" placeholder="0,00" defaultValue={state.values?.amount} />
      </Field>
      <Field label="Motivo" name="notes">
        <Input name="notes" defaultValue={state.values?.notes} placeholder="Ex.: depósito no banco" />
      </Field>
      <div className="flex items-end">
        <Button variant="secondary" disabled={pending}>
          Registrar
        </Button>
      </div>
      <div className="sm:col-span-4">
        <FormMessage message={state.message} ok={state.ok} />
      </div>
    </form>
  );
}

export function CloseCashForm({ expected }: { expected: string | null }) {
  const [state, action, pending] = useActionState(closeCash, {});
  return (
    <form
      action={action}
      onSubmit={confirmSubmit({
        message: "Fechar o caixa? Depois disso não será possível vender nem cancelar vendas deste caixa.",
        confirmLabel: "Fechar caixa",
        danger: true,
      })}
      className="grid gap-3 sm:grid-cols-3"
    >
      <Field label="Dinheiro contado na gaveta (R$) *" name="counted" error={state.errors?.counted} hint={expected ? `Esperado: ${expected}` : "Conte todo o dinheiro da gaveta, inclusive o troco inicial"}>
        <Input name="counted" inputMode="decimal" placeholder="0,00" defaultValue={state.values?.counted} required />
      </Field>
      <Field label="Observação" name="notes">
        <Input name="notes" defaultValue={state.values?.notes} />
      </Field>
      <div className="flex items-end">
        <Button variant="danger" disabled={pending}>
          {pending ? "Fechando..." : "Fechar caixa"}
        </Button>
      </div>
      <div className="sm:col-span-3">
        <FormMessage message={state.message} ok={state.ok} />
      </div>
    </form>
  );
}

export function UndoMovementButton({ id, label }: { id: string; label: string }) {
  const [state, action, pending] = useActionState(undoCashMovement, {});
  return (
    <form
      action={action}
      onSubmit={confirmSubmit({ message: `Desfazer ${label}? O movimento continua no histórico como desfeito.`, confirmLabel: "Desfazer" })}
      className="inline"
    >
      <input type="hidden" name="id" value={id} />
      <button className="text-xs text-slate-500 underline hover:text-slate-800" disabled={pending} aria-label={`Desfazer ${label}`}>
        {pending ? "Desfazendo..." : "Desfazer"}
      </button>
      {state.message && !state.ok && <span className="ml-2 text-xs text-red-600">{state.message}</span>}
    </form>
  );
}
