"use client";

import { useActionState, useState } from "react";
import { Button, Field, FormMessage, Input, Select } from "@/components/ui";
import { QtyInput } from "@/components/quantity";
import { ADJUST_REASONS } from "@/lib/stock";
import { unitName } from "@/lib/units";
import { adjustStockAction } from "../../estoque/actions";

export function AdjustStockForm({ productId, unit }: { productId: string; unit: string }) {
  const [state, action, pending] = useActionState(adjustStockAction.bind(null, productId), {});
  const v = state.values ?? {};
  const [reason, setReason] = useState(v.reason ?? "perda");
  const forced = ADJUST_REASONS.find((r) => r.value === reason)?.direction;
  const e = state.errors ?? {};
  return (
    <form action={action} key={state.ok ? "ok" : "form"} className="grid gap-3 sm:grid-cols-2">
      <div className="sm:col-span-2">
        <FormMessage message={state.message} ok={state.ok} />
      </div>
      <Field label="Motivo" name="reason" error={e.reason} className="sm:col-span-2">
        <Select name="reason" value={reason} onChange={(ev) => setReason(ev.target.value)}>
          {ADJUST_REASONS.map((r) => (
            <option key={r.value} value={r.value}>
              {r.label}
            </option>
          ))}
        </Select>
      </Field>
      {forced ? (
        <input type="hidden" name="direction" value={forced} />
      ) : (
        <Field label="Tipo" name="direction">
          <Select name="direction" defaultValue={v.direction ?? "entrada"}>
            <option value="entrada">Entrada (+)</option>
            <option value="saida">Saída (−)</option>
          </Select>
        </Field>
      )}
      <Field label={`Quantidade em ${unitName(unit).toLowerCase()} (${unit})`} name="quantity" error={e.quantity} className={forced ? "sm:col-span-2" : ""}>
        <QtyInput name="quantity" unit={unit} defaultValue={state.ok ? "" : (v.quantity ?? "")} required />
      </Field>
      <Field label="Observação" name="notes" error={e.notes} hint="Obrigatória: fica no histórico" className="sm:col-span-2">
        <Input name="notes" defaultValue={state.ok ? "" : (v.notes ?? "")} required minLength={3} placeholder="Ex.: 3 pães queimados" />
      </Field>
      <div className="sm:col-span-2">
        <Button disabled={pending} variant="secondary">
          {pending ? "Ajustando..." : "Ajustar estoque"}
        </Button>
      </div>
    </form>
  );
}
