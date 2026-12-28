"use client";

import { useActionState } from "react";
import { Button, ButtonLink, Field, FormMessage, Input } from "@/components/ui";
import { WEEKDAYS, weekHoursToForm } from "@/lib/agenda";
import { bpsToInput } from "@/lib/commission";
import { saveProfessionalAction } from "./actions";

type Prof = {
  id: string;
  name: string;
  phone: string | null;
  color: string;
  active: boolean;
  commissionBps?: number;
  productCommissionBps?: number;
  hours: { weekday: number; startMin: number; endMin: number }[];
};

const COLORS = ["#10b981", "#6366f1", "#f59e0b", "#ec4899", "#0ea5e9", "#8b5cf6", "#ef4444", "#14b8a6"];

/** Padrão para quem está cadastrando: terça a sábado, 09:00-19:00 com almoço 12:00-13:00 (palpite comum em salão/barbearia). */
const DEFAULT_HOURS = [2, 3, 4, 5, 6].flatMap((d) => [
  { weekday: d, startMin: 9 * 60, endMin: 12 * 60 },
  { weekday: d, startMin: 13 * 60, endMin: 19 * 60 },
]);

export function ProfessionalForm({ professional, showCommission }: { professional?: Prof; showCommission: boolean }) {
  const [state, action, pending] = useActionState(saveProfessionalAction.bind(null, professional?.id ?? null), {});
  const sv = state.values;
  const v = (k: string, d?: string | null) => sv?.[k] ?? (d ?? "");
  const e = state.errors ?? {};
  const days = weekHoursToForm(professional?.hours ?? DEFAULT_HOURS);

  return (
    <form action={action} className="grid max-w-3xl gap-4 md:grid-cols-6">
      <div className="md:col-span-6">
        <FormMessage message={state.message} ok={state.ok} />
      </div>
      <Field label="Nome *" name="name" error={e.name} className="md:col-span-4">
        <Input name="name" defaultValue={v("name", professional?.name)} required />
      </Field>
      <Field label="Telefone" name="phone" error={e.phone} className="md:col-span-2">
        <Input name="phone" inputMode="tel" defaultValue={v("phone", professional?.phone)} />
      </Field>
      {showCommission && (
        <Field
          label="Comissão sobre serviços (%)"
          name="commission"
          error={e.commission}
          hint="Aparece no relatório por profissional. Vazio = sem comissão."
          className="md:col-span-2"
        >
          <Input name="commission" inputMode="decimal" placeholder="ex.: 40" defaultValue={v("commission", bpsToInput(professional?.commissionBps ?? 0))} />
        </Field>
      )}
      {showCommission && (
        <Field
          label="Comissão sobre produtos (%)"
          name="productCommission"
          error={e.productCommission}
          hint="Produtos vendidos na mesma venda do profissional."
          className="md:col-span-2"
        >
          <Input
            name="productCommission"
            inputMode="decimal"
            placeholder="ex.: 10"
            defaultValue={v("productCommission", bpsToInput(professional?.productCommissionBps ?? 0))}
          />
        </Field>
      )}
      <fieldset className="md:col-span-6">
        <legend className="mb-1 text-sm font-medium text-slate-700">Cor na agenda</legend>
        <div className="flex flex-wrap gap-2">
          {COLORS.map((c) => (
            <label key={c} className="cursor-pointer">
              <input
                type="radio"
                name="color"
                value={c}
                defaultChecked={(sv?.color ?? professional?.color ?? COLORS[0]) === c}
                className="peer sr-only"
              />
              <span
                className="block h-8 w-8 rounded-full ring-offset-2 peer-checked:ring-2 peer-checked:ring-slate-900"
                style={{ backgroundColor: c }}
                aria-label={c}
              />
            </label>
          ))}
        </div>
      </fieldset>

      <fieldset className="md:col-span-6">
        <legend className="mb-2 text-sm font-medium text-slate-700">Expediente</legend>
        <div className="table-card">
          <table className="w-full text-sm">
            <thead className="bg-slate-50 text-left text-slate-600">
              <tr>
                <th className="px-3 py-2">Dia</th>
                <th className="px-3 py-2">Entrada</th>
                <th className="px-3 py-2">Saída</th>
                <th className="px-3 py-2">Intervalo (opcional)</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {days.map((d, i) => (
                <tr key={i}>
                  <td data-main className="px-3 py-2">
                    <label className="flex items-center gap-2">
                      <input type="checkbox" name={`d${i}_on`} defaultChecked={sv ? sv[`d${i}_on`] === "on" : d.on} />
                      {WEEKDAYS[i]}
                    </label>
                    {e[`d${i}`] && <p className="text-xs text-red-600">{e[`d${i}`]}</p>}
                  </td>
                  <td data-label="Entrada" className="px-3 py-2">
                    <Input type="time" name={`d${i}_start`} aria-label={`Entrada ${WEEKDAYS[i]}`} defaultValue={v(`d${i}_start`, d.start)} className="w-28" />
                  </td>
                  <td data-label="Saída" className="px-3 py-2">
                    <Input type="time" name={`d${i}_end`} aria-label={`Saída ${WEEKDAYS[i]}`} defaultValue={v(`d${i}_end`, d.end)} className="w-28" />
                  </td>
                  <td data-wide data-label="Intervalo (opcional)" className="flex items-center gap-1 px-3 py-2">
                    <Input type="time" name={`d${i}_break_start`} aria-label={`Início do intervalo ${WEEKDAYS[i]}`} defaultValue={v(`d${i}_break_start`, d.breakStart)} className="w-28" />
                    <span className="text-slate-400">às</span>
                    <Input type="time" name={`d${i}_break_end`} aria-label={`Fim do intervalo ${WEEKDAYS[i]}`} defaultValue={v(`d${i}_break_end`, d.breakEnd)} className="w-28" />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </fieldset>

      <label className="flex items-center gap-2 text-sm md:col-span-6">
        <input type="checkbox" name="active" defaultChecked={sv ? sv.active === "on" : professional?.active ?? true} /> Ativo (aparece na agenda)
      </label>
      <div className="flex gap-2 md:col-span-6">
        <Button disabled={pending}>{pending ? "Salvando..." : "Salvar"}</Button>
        <ButtonLink href="/profissionais" variant="secondary">
          Cancelar
        </ButtonLink>
      </div>
    </form>
  );
}
