"use client";

import { useActionState } from "react";
import { Button, FormMessage, Input } from "@/components/ui";
import { setIdleDays } from "./actions";

export function IdleDays({ days }: { days: number }) {
  const [state, action, pending] = useActionState(setIdleDays, {});
  return (
    <details className="mt-2">
      <summary className="cursor-pointer font-medium text-emerald-800">Alterar prazo da empresa</summary>
      <form action={action} className="mt-2 flex flex-wrap items-end gap-2">
        <label>Dias sem saída
          <Input name="days" type="number" min={1} max={36500} required defaultValue={days} className="mt-1 w-28" />
        </label>
        <Button type="submit" disabled={pending}>Salvar prazo</Button>
        <div role="status"><FormMessage message={state.message} ok={state.ok} /></div>
      </form>
    </details>
  );
}
