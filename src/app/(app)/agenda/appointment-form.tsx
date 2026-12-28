"use client";

import { useActionState, useEffect, useMemo, useState } from "react";
import { Button, ButtonLink, Field, FormMessage, Input, Select, Textarea, cx } from "@/components/ui";
import { Lookup, type LookupOption } from "@/components/combobox";
import { formatMoney } from "@/lib/format";
import { formatTime, parseTime, toLocal } from "@/lib/agenda";
import { freeSlotsAction, saveAppointmentAction } from "./actions";

export type FormProfessional = { id: string; name: string; color: string };
export type FormService = { id: string; name: string; priceCents: number; durationMin: number };

export type AppointmentInitial = {
  id?: string;
  professionalId?: string;
  date: string;
  time?: string;
  customerName?: string;
  customerPhone?: string | null;
  serviceIds?: string[];
  durationMin?: number | null;
  notes?: string | null;
};

export function AppointmentForm({
  initial,
  professionals,
  services,
  customer: initialCustomer,
  cancelHref,
}: {
  initial: AppointmentInitial;
  professionals: FormProfessional[];
  services: FormService[];
  customer: LookupOption | null;
  cancelHref: string;
}) {
  const [state, action, pending] = useActionState(saveAppointmentAction.bind(null, initial.id ?? null), {});
  const sv = state.values;
  const e = state.errors ?? {};

  // Campos controlados (precisam recalcular duração e horários livres).
  const [professionalId, setProfessionalId] = useState(sv?.professionalId ?? initial.professionalId ?? professionals[0]?.id ?? "");
  const [date, setDate] = useState(sv?.date ?? initial.date);
  const [time, setTime] = useState(sv?.time ?? initial.time ?? "");
  const [selected, setSelected] = useState<string[]>(
    sv?.serviceIds ? sv.serviceIds.split(",").filter(Boolean) : initial.serviceIds ?? [],
  );
  const [customDuration, setCustomDuration] = useState(sv?.durationMin ?? (initial.durationMin ? String(initial.durationMin) : ""));
  const [customer, setCustomer] = useState(initialCustomer);
  const [serviceFilter, setServiceFilter] = useState("");
  const [slots, setSlots] = useState<number[] | null>(null);
  const [slotsNote, setSlotsNote] = useState("");
  const [blocks, setBlocks] = useState<string[]>([]);
  // O encaixe em folga vale só para o profissional e o dia em que foi marcado: ao trocar, precisa marcar de novo.
  const dayKey = `${professionalId}|${date}`;
  const [allowedDay, setAllowedDay] = useState<string | null>(null);

  const chosen = useMemo(() => selected.map((id) => services.find((s) => s.id === id)).filter((s): s is FormService => !!s), [selected, services]);
  const sumDuration = chosen.reduce((acc, s) => acc + s.durationMin, 0);
  const totalCents = chosen.reduce((acc, s) => acc + s.priceCents, 0);
  const duration = Number(customDuration) > 0 ? Number(customDuration) : Math.max(sumDuration, 5);
  const startMin = parseTime(time);
  const endLabel = startMin != null && chosen.length ? formatTime(Math.min(startMin + duration, 24 * 60)) : null;

  useEffect(() => {
    if (!professionalId || !/^\d{4}-\d{2}-\d{2}$/.test(date)) return;
    let alive = true;
    freeSlotsAction({ professionalId, date, durationMin: duration, excludeId: initial.id ?? null }).then((r) => {
      if (!alive) return;
      setBlocks(r.blocks);
      const now = toLocal(new Date());
      setSlots(date === now.date ? r.slots.filter((m) => m > now.minutes) : date < now.date ? [] : r.slots);
      setSlotsNote(
        date < now.date
          ? "Essa data já passou."
          : r.blocks.length > 0
            ? "Nenhum horário livre neste dia por causa do bloqueio abaixo."
          : !r.worksThatDay
            ? "Esse profissional não trabalha neste dia da semana (veja o expediente no cadastro dele). Dá para marcar como encaixe."
            : date === now.date && r.slots.length > 0
              ? "Os horários livres de hoje já passaram. Dá para marcar como encaixe."
              : "Nenhum horário livre para essa duração neste dia. Dá para marcar como encaixe.",
      );
    });
    return () => {
      alive = false;
    };
    // `state`: depois de uma recusa, busca de novo (alguém pode ter acabado de cadastrar uma folga).
  }, [professionalId, date, duration, initial.id, state]);

  const filteredServices = serviceFilter.trim()
    ? services.filter((s) => s.name.toLowerCase().includes(serviceFilter.trim().toLowerCase()) || selected.includes(s.id))
    : services;

  return (
    <form action={action} className="grid max-w-4xl gap-4 md:grid-cols-6">
      <div className="md:col-span-6">
        <FormMessage message={state.message} ok={state.ok} />
      </div>

      <Field label="Profissional *" name="professionalId" error={e.professionalId} className="md:col-span-2">
        <Select name="professionalId" value={professionalId} onChange={(ev) => setProfessionalId(ev.target.value)} required>
          <option value="">Escolha...</option>
          {professionals.map((p) => (
            <option key={p.id} value={p.id}>
              {p.name}
            </option>
          ))}
        </Select>
      </Field>
      <Field label="Data *" name="date" error={e.date} className="md:col-span-2">
        <Input type="date" name="date" value={date} onChange={(ev) => setDate(ev.target.value)} required />
      </Field>
      <Field
        label="Horário *"
        name="time"
        error={e.time}
        hint={endLabel ? `Termina às ${endLabel} (${duration} min)` : undefined}
        className="md:col-span-2"
      >
        <Input type="time" name="time" step={300} value={time} onChange={(ev) => setTime(ev.target.value)} required />
      </Field>

      <div className="md:col-span-6">
        <p className="mb-1 text-sm font-medium text-slate-700">Horários livres</p>
        {slots == null ? (
          <p className="text-xs text-slate-500">Escolha o profissional e a data.</p>
        ) : slots.length === 0 ? (
          <p className="text-xs text-slate-500">{slotsNote}</p>
        ) : (
          <div className="flex max-h-28 flex-wrap gap-1 overflow-y-auto">
            {slots.map((m) => (
              <button
                key={m}
                type="button"
                onClick={() => setTime(formatTime(m))}
                className={cx(
                  "rounded-md border px-2 py-1 text-xs",
                  formatTime(m) === time ? "border-emerald-600 bg-emerald-600 text-white" : "border-slate-300 bg-white hover:border-emerald-500",
                )}
              >
                {formatTime(m)}
              </button>
            ))}
          </div>
        )}
        {blocks.length > 0 && (
          <div role="status" className="mt-2 rounded-md border border-amber-300 bg-amber-50 px-3 py-2 text-sm text-amber-900">
            {blocks.map((b, i) => (
              <p key={i}>Sem atendimento: {b}</p>
            ))}
            <label className="mt-1 flex items-center gap-2 font-medium">
              <input
                type="checkbox"
                name="allowBlocked"
                checked={allowedDay === dayKey}
                onChange={(ev) => setAllowedDay(ev.target.checked ? dayKey : null)}
              />
              Encaixar mesmo assim
            </label>
          </div>
        )}
      </div>

      <Field label="Cliente cadastrado" name="customerId" error={e.customerId} hint={customer ? undefined : "Sem cadastro? Digite só o nome."} className="md:col-span-3">
        <Lookup kind="clientes" name="customerId" id="customerId" selected={customer} onSelect={setCustomer} placeholder="Buscar por nome ou telefone" />
      </Field>
      {customer ? (
        <input type="hidden" name="customerName" value={customer.name} />
      ) : (
        <Field label="Nome do cliente *" name="customerName" error={e.customerName} className="md:col-span-3 lg:col-span-2">
          <Input name="customerName" defaultValue={sv?.customerName ?? initial.customerName ?? ""} maxLength={120} />
        </Field>
      )}
      <Field label="Telefone/WhatsApp" name="customerPhone" className={customer ? "md:col-span-3" : "md:col-span-3 lg:col-span-1"}>
        <Input
          name="customerPhone"
          inputMode="tel"
          key={customer?.id ?? "none"}
          defaultValue={sv?.customerPhone ?? initial.customerPhone ?? customer?.phone ?? ""}
        />
      </Field>

      <fieldset className="md:col-span-6">
        <legend className="mb-1 flex w-full items-center justify-between text-sm font-medium text-slate-700">
          <span>Serviços *</span>
          {chosen.length > 0 && (
            <span className="font-normal text-slate-600">
              {chosen.length} serviço(s) · {sumDuration} min · {formatMoney(totalCents)}
            </span>
          )}
        </legend>
        {services.length > 8 && (
          <Input
            name="serviceFilter"
            placeholder="Filtrar serviços"
            value={serviceFilter}
            onChange={(ev) => setServiceFilter(ev.target.value)}
            className="mb-2 w-full"
          />
        )}
        {services.length === 0 ? (
          <p className="text-sm text-slate-500">Nenhum serviço ativo cadastrado. Cadastre em Serviços.</p>
        ) : (
          <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
            {filteredServices.map((s) => {
              const on = selected.includes(s.id);
              return (
                <label
                  key={s.id}
                  className={cx(
                    "flex cursor-pointer items-start gap-2 rounded-md border p-2 text-sm",
                    on ? "border-emerald-500 bg-emerald-50" : "border-slate-200 bg-white hover:border-slate-300",
                  )}
                >
                  <input
                    type="checkbox"
                    name="serviceIds"
                    value={s.id}
                    checked={on}
                    onChange={() => setSelected((prev) => (on ? prev.filter((x) => x !== s.id) : [...prev, s.id]))}
                    className="mt-0.5"
                  />
                  <span className="flex-1">
                    <span className="block font-medium">{s.name}</span>
                    <span className="text-xs text-slate-500">
                      {s.durationMin} min · {formatMoney(s.priceCents)}
                    </span>
                  </span>
                </label>
              );
            })}
          </div>
        )}
        {e.serviceIds && <p className="mt-1 text-xs text-red-600">{e.serviceIds}</p>}
      </fieldset>

      <Field
        label="Duração (min)"
        name="durationMin"
        error={e.durationMin}
        hint="Vazio = soma dos serviços"
        className="md:col-span-2"
      >
        <Input
          name="durationMin"
          type="number"
          min={5}
          step={5}
          placeholder={chosen.length ? String(sumDuration) : "Escolha os serviços"}
          value={customDuration}
          onChange={(ev) => setCustomDuration(ev.target.value)}
        />
      </Field>
      <Field label="Observação" name="notes" className="md:col-span-4">
        <Textarea name="notes" rows={2} maxLength={500} defaultValue={sv?.notes ?? initial.notes ?? ""} />
      </Field>

      <label className="flex items-center gap-2 text-sm md:col-span-6">
        <input type="checkbox" name="allowOutsideHours" defaultChecked={sv?.allowOutsideHours === "on"} />
        Encaixe fora do expediente (nunca permite dois clientes no mesmo horário)
      </label>

      <div className="flex gap-2 md:col-span-6">
        <Button disabled={pending}>{pending ? "Salvando..." : initial.id ? "Salvar alterações" : "Agendar"}</Button>
        <ButtonLink href={cancelHref} variant="secondary">
          Voltar
        </ButtonLink>
      </div>
    </form>
  );
}
