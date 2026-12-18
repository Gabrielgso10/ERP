"use client";

import { useActionState, useState } from "react";
import type { FinanceEntry } from "@/db/schema";
import { Button, ButtonLink, Field, FormMessage, Input, Select, Textarea } from "@/components/ui";
import { centsToInput, todayISO } from "@/lib/format";
import { PAYMENT_METHODS } from "@/lib/sales";
import { saveEntry } from "./actions";

export function EntryForm({
  type,
  entry,
  categories,
  customers,
}: {
  type: "pagar" | "receber";
  entry?: FinanceEntry;
  categories: string[];
  customers: { id: string; name: string }[];
}) {
  const [state, action, pending] = useActionState(saveEntry.bind(null, entry?.id ?? null), {});
  const v = (k: string, d?: string | number | null) => state.values?.[k] ?? (d == null ? "" : String(d));
  const e = state.errors ?? {};
  const [mode, setMode] = useState(v("mode", "unica"));
  const [paidNow, setPaidNow] = useState(state.values?.paidNow === "on");
  const isPay = type === "pagar";
  const editing = !!entry;

  return (
    <form action={action} className="grid max-w-3xl gap-4 md:grid-cols-6">
      <input type="hidden" name="type" value={type} />
      <div className="md:col-span-6">
        <FormMessage message={state.message} ok={state.ok} />
      </div>
      <Field label="Descrição *" name="description" error={e.description} className="md:col-span-4">
        <Input
          name="description"
          defaultValue={v("description", entry?.description)}
          placeholder={isPay ? "Ex.: Aluguel da loja" : "Ex.: Pacote 4 cortes - João"}
          required
        />
      </Field>
      <Field label="Categoria" name="category" error={e.category} className="md:col-span-2">
        <Input name="category" list="finance-categories" defaultValue={v("category", entry?.category)} autoComplete="off" />
        <datalist id="finance-categories">
          {categories.map((c) => (
            <option key={c} value={c} />
          ))}
        </datalist>
      </Field>
      {!isPay && (
        <Field label="Cliente" name="customerId" error={e.customerId} className="md:col-span-3">
          <Select name="customerId" defaultValue={v("customerId", entry?.customerId)}>
            <option value="">— sem cadastro —</option>
            {customers.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
              </option>
            ))}
          </Select>
        </Field>
      )}
      <Field
        label={isPay ? "Fornecedor / a quem pagar" : "Ou nome de quem vai pagar"}
        name="counterparty"
        error={e.counterparty}
        className="md:col-span-3"
      >
        <Input name="counterparty" defaultValue={v("counterparty", entry?.counterparty)} />
      </Field>
      <Field label={editing ? "Valor (R$) *" : mode === "parcelar" ? "Valor total (R$) *" : "Valor (R$) *"} name="amount" error={e.amount} className="md:col-span-2">
        <Input name="amount" inputMode="decimal" placeholder="0,00" defaultValue={v("amount", entry ? centsToInput(entry.amountCents) : "")} required />
      </Field>
      <Field label={mode === "unica" || editing ? "Vencimento *" : "1º vencimento *"} name="dueDate" error={e.dueDate} className="md:col-span-2">
        <Input type="date" name="dueDate" defaultValue={v("dueDate", entry?.dueDate ?? todayISO())} required />
      </Field>
      {!editing && (
        <>
          <Field label="Repetição" name="mode" error={e.mode} className="md:col-span-2">
            <Select name="mode" value={mode} onChange={(ev) => setMode(ev.target.value)}>
              <option value="unica">Conta única</option>
              <option value="parcelar">Parcelar o valor</option>
              <option value="repetir">Repetir todo mês (conta fixa)</option>
            </Select>
          </Field>
          {mode !== "unica" && (
            <Field
              label={mode === "parcelar" ? "Nº de parcelas" : "Quantos meses"}
              name="count"
              error={e.count}
              hint={mode === "parcelar" ? "O valor total é dividido entre as parcelas." : "Cria uma conta por mês com o valor cheio."}
              className="md:col-span-2"
            >
              <Input type="number" name="count" min={2} max={120} defaultValue={v("count", mode === "repetir" ? 12 : 2)} />
            </Field>
          )}
          <label className="flex items-center gap-2 text-sm md:col-span-6">
            <input type="checkbox" name="paidNow" checked={paidNow} onChange={(ev) => setPaidNow(ev.target.checked)} />
            {isPay ? "Já está paga" : "Já foi recebida"}
            {mode !== "unica" && <span className="text-slate-500">(só a 1ª parcela)</span>}
          </label>
          {paidNow && (
            <>
              <Field label="Data do pagamento" name="paidDate" className="md:col-span-2">
                <Input type="date" name="paidDate" defaultValue={v("paidDate", todayISO())} />
              </Field>
              <Field label="Forma de pagamento" name="paymentMethod" className="md:col-span-2">
                <Select name="paymentMethod" defaultValue={v("paymentMethod")}>
                  <option value="">—</option>
                  {PAYMENT_METHODS.map((m) => (
                    <option key={m.value} value={m.value}>
                      {m.label}
                    </option>
                  ))}
                </Select>
              </Field>
            </>
          )}
        </>
      )}
      <Field label="Observações" name="notes" error={e.notes} className="md:col-span-6">
        <Textarea name="notes" rows={2} defaultValue={v("notes", entry?.notes)} />
      </Field>
      <div className="flex gap-2 md:col-span-6">
        <Button disabled={pending}>{pending ? "Salvando..." : "Salvar"}</Button>
        <ButtonLink href={entry ? `/financeiro/${entry.id}` : `/financeiro?tipo=${type}`} variant="secondary">
          Cancelar
        </ButtonLink>
      </div>
    </form>
  );
}
