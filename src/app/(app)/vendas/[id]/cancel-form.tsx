"use client";

import { useActionState } from "react";
import { Button, Field, FormMessage, Input } from "@/components/ui";
import { cancelSaleAction } from "../actions";

export function CancelSaleForm({ id }: { id: string }) {
  const [state, action, pending] = useActionState(cancelSaleAction.bind(null, id), {});
  return (
    <form
      action={action}
      onSubmit={(e) => {
        if (!window.confirm("Cancelar esta venda? Os produtos voltam para o estoque.")) e.preventDefault();
      }}
      className="flex flex-wrap items-end gap-2"
    >
      <Field label="Motivo do cancelamento" name="reason" error={state.errors?.reason} className="min-w-64 flex-1">
        <Input name="reason" required minLength={3} />
      </Field>
      <Button variant="danger" disabled={pending}>
        {pending ? "Cancelando..." : "Cancelar venda"}
      </Button>
      <div className="w-full">
        <FormMessage message={state.message} ok={state.ok} />
      </div>
    </form>
  );
}
