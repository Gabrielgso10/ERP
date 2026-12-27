"use client";

import { useActionState, useState } from "react";
import { Button, Field, FormMessage, Input, Select } from "@/components/ui";
import { formatMoney } from "@/lib/format";
import { addDaysISO, formatDate } from "@/lib/finance";
import { buildPayables } from "@/lib/stock";
import { PAYMENT_METHODS } from "@/lib/sales";
import { receivePurchaseAction } from "../actions";

export function ReceiveForm({
  id,
  totalCents,
  today,
  finance,
  invoiceNumber,
}: {
  id: string;
  totalCents: number;
  today: string;
  finance: boolean;
  invoiceNumber?: string | null;
}) {
  const [state, action, pending] = useActionState(receivePurchaseAction.bind(null, id), {});
  const v = state.values ?? {};
  const [payment, setPayment] = useState(v.payment ?? "prazo");
  const [installments, setInstallments] = useState(v.installments ?? "1");
  const [firstDue, setFirstDue] = useState(v.firstDueDate ?? addDaysISO(today, 30));
  const [intervalDays, setIntervalDays] = useState(v.intervalDays ?? "30");
  const preview =
    payment === "prazo" && /^\d{4}-\d{2}-\d{2}$/.test(firstDue)
      ? buildPayables(totalCents, firstDue, Number(installments) || 1, Number(intervalDays) || 30)
      : [];

  return (
    <form
      action={action}
      onSubmit={(e) => {
        if (!window.confirm("Confirmar a entrada? Os produtos entram no estoque e o custo é atualizado.")) e.preventDefault();
      }}
      className="grid gap-4 md:grid-cols-4"
    >
      <div className="md:col-span-4">
        <FormMessage message={state.message} ok={state.ok} />
      </div>
      <Field label="Data da entrega" name="receivedDate" className="md:col-span-2">
        <Input type="date" name="receivedDate" defaultValue={v.receivedDate ?? today} required />
      </Field>
      <Field label="Nº da nota do fornecedor" name="invoiceNumber" className="md:col-span-2">
        <Input name="invoiceNumber" defaultValue={v.invoiceNumber ?? invoiceNumber ?? ""} />
      </Field>
      {finance ? (
        <>
          <Field label="Pagamento" name="payment" className="md:col-span-2">
            <Select name="payment" value={payment} onChange={(e) => setPayment(e.target.value)}>
              <option value="prazo">A prazo (boleto / parcelas)</option>
              <option value="avista">À vista (já paguei)</option>
              <option value="nada">Não lançar no financeiro</option>
            </Select>
          </Field>
          {payment === "avista" && (
            <Field label="Forma de pagamento" name="paymentMethod" className="md:col-span-2">
              <Select name="paymentMethod" defaultValue={v.paymentMethod ?? "pix"}>
                {PAYMENT_METHODS.map((m) => (
                  <option key={m.value} value={m.value}>
                    {m.label}
                  </option>
                ))}
              </Select>
            </Field>
          )}
          {payment === "prazo" && (
            <>
              <Field label="Parcelas" name="installments" className="md:col-span-1">
                <Input name="installments" type="number" min={1} max={24} value={installments} onChange={(e) => setInstallments(e.target.value)} />
              </Field>
              <Field label="A cada (dias)" name="intervalDays" className="md:col-span-1">
                <Input name="intervalDays" type="number" min={1} max={120} value={intervalDays} onChange={(e) => setIntervalDays(e.target.value)} />
              </Field>
              <Field label="1º vencimento" name="firstDueDate" error={state.errors?.firstDueDate} className="md:col-span-2">
                <Input type="date" name="firstDueDate" value={firstDue} onChange={(e) => setFirstDue(e.target.value)} />
              </Field>
              {preview.length > 0 && (
                <p className="text-xs text-slate-600 md:col-span-2 md:self-end">
                  {preview.map((p) => `${formatDate(p.dueDate)}: ${formatMoney(p.amountCents)}`).join(" · ")}
                </p>
              )}
            </>
          )}
        </>
      ) : (
        <input type="hidden" name="payment" value="nada" />
      )}
      <div className="md:col-span-4">
        <Button disabled={pending}>{pending ? "Dando entrada..." : "Dar entrada no estoque"}</Button>
      </div>
    </form>
  );
}
