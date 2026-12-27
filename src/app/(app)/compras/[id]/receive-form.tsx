"use client";

import { useActionState, useState } from "react";
import { confirmSubmit } from "@/components/confirm";
import { Button, Field, FormMessage, Input, Select } from "@/components/ui";
import { formatMoney } from "@/lib/format";
import { addDaysISO, formatDate } from "@/lib/finance";
import { calculateReceipt, type ReceiptItem } from "@/lib/receipts";
import { buildPayables, fromMilli, toMilli } from "@/lib/stock";
import { PAYMENT_METHODS } from "@/lib/sales";
import { receivePurchaseAction } from "../actions";

export function ReceiveForm({
  id,
  items, freight, discount, revision,
  today,
  finance,
  invoiceNumber,
}: {
  id: string;
  items: ReceiptItem[];
  freight: number;
  discount: number;
  revision: number;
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
  const [quantities, setQuantities] = useState(() => Object.fromEntries(items.map((item) => [
    item.id, String(Number(fromMilli(toMilli(item.quantity) - toMilli(item.receivedQty)))).replace(".", ","),
  ])));
  const receipt = calculateReceipt(items, freight, discount, quantities);
  const totalCents = receipt.amountCents ?? 0;
  const preview =
    totalCents > 0 && payment === "prazo" && /^\d{4}-\d{2}-\d{2}$/.test(firstDue)
      ? buildPayables(totalCents, firstDue, Number(installments) || 1, Number(intervalDays) || 30)
      : [];

  return (
    <>
    <form
      action={action}
      onSubmit={confirmSubmit({ message: "Confirmar a entrada? Os produtos entram no estoque e o custo é atualizado.", confirmLabel: "Dar entrada" })}
      className="grid gap-4 md:grid-cols-4"
    >
      <div className="md:col-span-4">
        <FormMessage message={state.message} ok={state.ok} />
      </div>
      <input type="hidden" name="revision" value={revision} />
      {items.map((item, index) => {
        const balance = toMilli(item.quantity) - toMilli(item.receivedQty);
        const name = "qty-" + item.id;
        if (!balance) return <input key={item.id} type="hidden" name={name} value="0" />;
        return (
          <label key={item.id} className="flex flex-col gap-1 text-sm md:col-span-4">
            Receber {item.description} · item {index + 1} · saldo {Number(fromMilli(balance)).toLocaleString("pt-BR")} {item.unit}
            <Input name={name} inputMode="decimal" required value={quantities[item.id]}
              onChange={(event) => setQuantities({ ...quantities, [item.id]: event.target.value })} />
          </label>
        );
      })}
      <p aria-live="polite" className="font-medium md:col-span-4">
        {receipt.error ?? `Valor desta entrega: ${formatMoney(totalCents)}`}
      </p>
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
        <Button disabled={pending || !!receipt.error}>{pending ? "Dando entrada..." : "Dar entrada no estoque"}</Button>
      </div>
    </form>
    {revision > 0 && (
      <form action={action} className="mt-5 border-t pt-4"
        onSubmit={confirmSubmit({
          message: "Encerrar sem receber o saldo restante? As entradas e contas já registradas serão mantidas.",
          confirmLabel: "Encerrar saldo",
          danger: true,
        })}>
        <input type="hidden" name="closeBalance" value="1" />
        <input type="hidden" name="revision" value={revision} />
        <input type="hidden" name="receivedDate" value={today} />
        <input type="hidden" name="payment" value="nada" />
        <Button variant="secondary" disabled={pending}>Encerrar saldo sem receber</Button>
      </form>
    )}
    </>
  );
}
