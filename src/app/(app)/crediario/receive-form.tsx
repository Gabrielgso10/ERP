"use client";

import { useActionState, useState, useTransition } from "react";
import { askConfirm } from "@/components/confirm";
import { Button, Field, FormMessage, Input, Select } from "@/components/ui";
import { centsToInput, formatMoney, parseMoneyToCents } from "@/lib/format";
import { PAYMENT_METHODS } from "@/lib/sales";
import { receiveInstallmentAction, undoReceiptAction } from "./actions";

export function ReceiveForm({ id, revision, amountCents, label }: { id: string; revision: number; amountCents: number; label: string }) {
  const [open, setOpen] = useState(false);
  const [amount, setAmount] = useState(centsToInput(amountCents));
  const [method, setMethod] = useState("dinheiro");
  const [rest, setRest] = useState("aberto");
  const [state, action, pending] = useActionState(receiveInstallmentAction.bind(null, id, revision), {});
  const cents = parseMoneyToCents(amount);
  const diff = cents == null ? 0 : cents - amountCents;

  if (!open) {
    return (
      <Button type="button" variant="secondary" onClick={() => setOpen(true)} aria-label={`Receber ${label}`}>
        Receber
      </Button>
    );
  }
  return (
    <form action={action} className="grid w-full animate-rise gap-3 rounded-md bg-slate-50 p-3 sm:grid-cols-2">
      <Field label="Valor recebido (R$)" name="amount" error={state.errors?.amount}>
        <Input name="amount" inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value)} autoFocus required />
      </Field>
      <Field label="Forma" name="method" error={state.errors?.method}>
        <Select name="method" value={method} onChange={(e) => setMethod(e.target.value)}>
          {PAYMENT_METHODS.map((m) => (
            <option key={m.value} value={m.value}>
              {m.label}
            </option>
          ))}
        </Select>
      </Field>
      {diff > 0 && <p className="text-sm text-slate-600 sm:col-span-2">{formatMoney(diff)} acima da parcela entram como juros.</p>}
      {diff < 0 && (
        <Field label={`Faltam ${formatMoney(-diff)}`} name="rest" className="sm:col-span-2">
          <Select name="rest" value={rest} onChange={(e) => setRest(e.target.value)}>
            <option value="aberto">Deixar o restante em aberto</option>
            <option value="desconto">Dar o restante como desconto e encerrar a parcela</option>
          </Select>
          {rest === "desconto" && (
            <span className="text-sm text-slate-600">
              A dívida de {formatMoney(-diff)} é perdoada. Para cancelar a venda depois, será preciso desfazer este encerramento.
            </span>
          )}
        </Field>
      )}
      <div className="sm:col-span-2">
        <FormMessage message={state.message} ok={state.ok} />
      </div>
      <div className="flex gap-2 sm:col-span-2">
        <Button disabled={pending || state.ok}>{pending ? "Registrando..." : "Confirmar recebimento"}</Button>
        <Button type="button" variant="secondary" disabled={pending} onClick={() => setOpen(false)}>
          Voltar
        </Button>
      </div>
    </form>
  );
}

export function UndoReceiptButton({ id, revision, received, label }: { id: string; revision: number; received: string; label: string }) {
  const [pending, start] = useTransition();
  const [message, setMessage] = useState<string>();
  return (
    <span className="flex flex-col items-end gap-1">
      <Button
        type="button"
        variant="secondary"
        disabled={pending}
        aria-label={`Desfazer recebimento de ${label}`}
        onClick={async () => {
          if (!(await askConfirm({ message: `Desfazer o recebimento de ${label} (${received})? A parcela volta a ficar em aberto.`, confirmLabel: "Desfazer" }))) return;
          start(async () => {
            const r = await undoReceiptAction(id, revision);
            setMessage(r.ok ? undefined : r.message);
          });
        }}
      >
        {pending ? "..." : "Desfazer"}
      </Button>
      <FormMessage message={message} />
    </span>
  );
}
