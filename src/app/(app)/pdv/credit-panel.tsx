"use client";

import { useEffect, useState } from "react";
import { Input, Select } from "@/components/ui";
import { addMonths, formatDate } from "@/lib/finance";
import { formatMoney, todayISO } from "@/lib/format";
import { creditPlan, type CreditTerms } from "@/lib/credit";
import { MAX_INSTALLMENTS } from "@/lib/sales";
import { customerCreditAction } from "./actions";

export function defaultCredit(): CreditTerms {
  return { count: 2, firstDueDate: addMonths(todayISO(), 1) };
}

/** Parcelas da parte da venda no crediário, com o que o cliente já deve. */
export function CreditPanel({
  amountCents,
  terms,
  onChange,
  customer,
  disabled,
}: {
  amountCents: number;
  terms: CreditTerms;
  onChange: (terms: CreditTerms) => void;
  customer: { id: string; name: string } | null;
  disabled?: boolean;
}) {
  const [debt, setDebt] = useState<{ id: string; openCents: number; overdueCents: number } | null>(null);
  const id = customer?.id;
  useEffect(() => {
    if (!id) return;
    let current = true;
    customerCreditAction(id).then(
      (r) => {
        if (current && r) setDebt({ id, ...r });
      },
      // Só um aviso: sem conexão, a venda segue para a conferência do servidor.
      () => {},
    );
    return () => {
      current = false;
    };
  }, [id]);

  const known = debt && debt.id === id ? debt : null;
  const plan = terms.firstDueDate && amountCents >= terms.count ? creditPlan(amountCents, terms) : [];

  return (
    <div className="mt-2 flex animate-rise flex-col gap-2 rounded-md border border-slate-200 bg-slate-50 p-3 text-sm">
      <h3 className="font-medium">Parcelas do crediário</h3>
      {!customer && <p className="text-amber-800">Escolha o cliente acima: o crediário fica no nome dele.</p>}
      {known && known.openCents > 0 && (
        <p role="status" className={known.overdueCents > 0 ? "text-red-700" : "text-amber-800"}>
          {customer!.name} já deve {formatMoney(known.openCents)}
          {known.overdueCents > 0 && `, sendo ${formatMoney(known.overdueCents)} em atraso`}.
        </p>
      )}
      <div className="grid grid-cols-2 gap-2">
        <label className="flex flex-col gap-1">
          <span className="font-medium text-slate-700">Parcelas</span>
          <Select name="creditCount" value={terms.count} disabled={disabled} onChange={(e) => onChange({ ...terms, count: Number(e.target.value) })}>
            {Array.from({ length: MAX_INSTALLMENTS }, (_, i) => (
              <option key={i} value={i + 1}>
                {i + 1}x
              </option>
            ))}
          </Select>
        </label>
        <label className="flex flex-col gap-1">
          <span className="font-medium text-slate-700">1º vencimento</span>
          <Input type="date" name="creditFirst" min={todayISO()} value={terms.firstDueDate} disabled={disabled} onChange={(e) => onChange({ ...terms, firstDueDate: e.target.value })} />
        </label>
      </div>
      {plan.length > 0 && (
        <ol className="max-h-40 divide-y divide-slate-200 overflow-y-auto tabular-nums">
          {plan.map((p) => (
            <li key={p.installment} className="flex justify-between gap-2 py-1">
              <span>
                {p.installment}/{plan.length} · {formatDate(p.dueDate)}
              </span>
              <span>{formatMoney(p.amountCents)}</span>
            </li>
          ))}
        </ol>
      )}
    </div>
  );
}
