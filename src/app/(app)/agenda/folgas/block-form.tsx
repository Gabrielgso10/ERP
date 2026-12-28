"use client";

import { useActionState, useState } from "react";
import { Button, ButtonLink, Field, FormMessage, Input, Select } from "@/components/ui";
import { keepFields } from "@/components/keep-fields";
import { formatTime } from "@/lib/agenda";
import { BLOCK_KINDS, type ScheduleBlock } from "@/lib/schedule-blocks";
import { saveScheduleBlockAction } from "./actions";

export type BlockInitial = Partial<Omit<ScheduleBlock, "startDate">> & { startDate: string };

export function BlockForm({
  initial,
  professionals,
  professionalLabel,
}: {
  initial: BlockInitial;
  professionals: { id: string; name: string }[];
  professionalLabel: string;
}) {
  const [state, action, pending] = useActionState(saveScheduleBlockAction.bind(null, initial.id ?? null), {});
  const e = state.errors ?? {};
  const [startDate, setStartDate] = useState(initial.startDate);
  const [endDate, setEndDate] = useState(initial.endDate ?? initial.startDate);
  const [partial, setPartial] = useState(initial.startMin != null);
  const conflicts = state.conflicts;

  return (
    <form action={action} onSubmit={keepFields(action)} className="grid max-w-3xl gap-4 md:grid-cols-6">
      <div className="md:col-span-6">
        <FormMessage message={state.message} />
      </div>

      <Field label="Quem não atende *" name="professionalId" error={e.professionalId} className="md:col-span-3">
        <Select name="professionalId" defaultValue={initial.professionalId ?? ""}>
          <option value="">Todos (estabelecimento fechado)</option>
          {professionals.map((p) => (
            <option key={p.id} value={p.id}>
              {p.name}
            </option>
          ))}
        </Select>
      </Field>
      <Field label="Motivo *" name="kind" error={e.kind} className="md:col-span-3">
        <Select name="kind" defaultValue={initial.kind ?? "folga"}>
          {BLOCK_KINDS.map((k) => (
            <option key={k.value} value={k.value}>
              {k.label}
            </option>
          ))}
        </Select>
      </Field>

      <Field label="Primeiro dia *" name="startDate" error={e.startDate} className="md:col-span-3">
        <Input
          type="date"
          name="startDate"
          value={startDate}
          onChange={(ev) => {
            // Folga de um dia: o último acompanha o primeiro, para não ficar para trás.
            if (endDate === startDate || endDate < ev.target.value) setEndDate(ev.target.value);
            setStartDate(ev.target.value);
          }}
          required
        />
      </Field>
      <Field label="Último dia *" name="endDate" error={e.endDate} hint="Este dia também fica sem atendimento" className="md:col-span-3">
        <Input type="date" name="endDate" value={endDate} onChange={(ev) => setEndDate(ev.target.value)} required />
      </Field>

      <label className="flex items-center gap-2 text-sm md:col-span-6">
        <input type="checkbox" name="partial" checked={partial} onChange={(ev) => setPartial(ev.target.checked)} />
        Só uma parte do dia
      </label>
      {partial && (
        <>
          <Field label="Das *" name="startTime" error={e.startTime} className="md:col-span-3">
            <Input type="time" name="startTime" defaultValue={initial.startMin != null ? formatTime(initial.startMin) : ""} required />
          </Field>
          <Field label="Até *" name="endTime" error={e.endTime} hint="Vale para cada dia do período" className="md:col-span-3">
            {/* O campo de hora não aceita 24:00: fim do dia aparece como 23:59. */}
            <Input
              type="time"
              name="endTime"
              defaultValue={initial.endMin != null ? formatTime(Math.min(initial.endMin, 24 * 60 - 1)) : ""}
              required
            />
          </Field>
        </>
      )}

      <Field label="Descrição" name="description" error={e.description} hint="Ex.: Natal, curso. Toda a equipe vê na agenda." className="md:col-span-6">
        <Input name="description" maxLength={80} defaultValue={initial.description ?? ""} />
      </Field>
      {!initial.id && (
        <p className="text-xs text-slate-500 md:col-span-6">
          Folga toda semana, no mesmo dia? Tire esse dia do expediente no cadastro do {professionalLabel.toLowerCase()}.
        </p>
      )}

      {conflicts && (
        <div role="alert" className="rounded-md border border-amber-300 bg-amber-50 px-3 py-3 text-sm text-amber-900 md:col-span-6">
          <p className="font-semibold">
            {conflicts.again
              ? "Estes clientes foram marcados ou mudaram de horário depois do aviso anterior:"
              : conflicts.total === 1
                ? "Há 1 cliente marcado neste período."
                : `Há ${conflicts.total} clientes marcados neste período.`}
          </p>
          <p>Nada foi salvo ainda. Ao salvar mesmo assim, os horários deles continuam na agenda até você remarcar ou cancelar.</p>
          <ul className="mt-2 list-disc pl-5">
            {conflicts.shown.map((c) => (
              <li key={c.id}>
                <a href={`/agenda/${c.id}`} target="_blank" className="underline">
                  {c.text}
                </a>
              </li>
            ))}
          </ul>
          {conflicts.total > conflicts.shown.length && <p className="mt-1">E mais {conflicts.total - conflicts.shown.length}.</p>}
          <input type="hidden" name="seen" value={conflicts.keys.join(",")} />
        </div>
      )}

      <div className="flex flex-wrap gap-2 md:col-span-6">
        <Button disabled={pending}>{pending ? "Salvando..." : conflicts ? "Salvar mesmo assim" : "Salvar"}</Button>
        <ButtonLink href="/agenda/folgas" variant="secondary">
          Cancelar
        </ButtonLink>
      </div>
    </form>
  );
}
