"use client";

import { useActionState } from "react";
import { confirmSubmit } from "@/components/confirm";
import { Button, Field, FormMessage, Input } from "@/components/ui";
import { cancelPurchaseAction } from "../actions";

export function CancelPurchaseForm({ id, received }: { id: string; received: boolean }) {
  const [state, action, pending] = useActionState(cancelPurchaseAction.bind(null, id), {});
  const confirmText = received
    ? "Estornar esta compra? Os produtos saem do estoque e as contas a pagar em aberto são apagadas."
    : "Cancelar este pedido?";
  return (
    <form
      action={action}
      onSubmit={confirmSubmit({ message: confirmText, confirmLabel: received ? "Estornar compra" : "Cancelar pedido", danger: true })}
      className="flex flex-wrap items-end gap-2"
    >
      <Field label="Motivo" name="reason" error={state.errors?.reason} className="min-w-64 flex-1">
        <Input name="reason" defaultValue={state.values?.reason} required minLength={3} />
      </Field>
      <Button variant="danger" disabled={pending}>
        {pending ? "Cancelando..." : received ? "Estornar compra" : "Cancelar pedido"}
      </Button>
      <div className="w-full">
        <FormMessage message={state.message} ok={state.ok} />
      </div>
    </form>
  );
}
