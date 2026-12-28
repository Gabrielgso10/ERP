import Link from "next/link";
import { requireAgenda } from "@/server/agenda-guard";
import { getDay } from "@/server/agenda";
import { ButtonLink, Card, EmptyState, PageHeader, cx } from "@/components/ui";
import { RowLink } from "@/components/row-link";
import { formatMoney, todayISO } from "@/lib/format";
import { addDays, dayWindow, formatLongDate, formatTime, statusInfo, toLocal } from "@/lib/agenda";
import { can } from "@/lib/permissions";
import { isUuid } from "@/lib/ids";
import { blockInterval, blockLabel, blockPeriod, blocksOn, findBlock, holidayOn, isCalendarDate, isWholeDay } from "@/lib/schedule-blocks";

export const metadata = { title: "Agenda" };

/** Altura de 1 minuto na grade (px). 30 min = 48px. */
const PX_PER_MIN = 1.6;
const SLOT_MIN = 30;

export default async function AgendaPage({ searchParams }: { searchParams: Promise<{ data?: string; prof?: string }> }) {
  const { session } = await requireAgenda();
  const sp = await searchParams;
  const today = todayISO();
  const date = isCalendarDate(sp.data) ? sp.data : today;
  const profFilter = sp.prof && isUuid(sp.prof) ? sp.prof : null;

  const day = (await getDay(session.companyId, date))!;
  const professionals = profFilter ? day.professionals.filter((p) => p.id === profFilter) : day.professionals;
  const visibleIds = new Set(professionals.map((p) => p.id));
  const appts = day.appointments.filter((a) => visibleIds.has(a.professionalId));
  const hours = day.hours.filter((h) => visibleIds.has(h.professionalId));

  const win = dayWindow([...hours, ...appts.map((a) => ({ startMin: a.startMin, endMin: a.endMin }))]);
  const height = (win.endMin - win.startMin) * PX_PER_MIN;
  const hourMarks: number[] = [];
  for (let m = win.startMin; m <= win.endMin; m += 60) hourMarks.push(m);
  const now = toLocal(new Date());
  const closures = day.blocks.filter((b) => b.professionalId === null);
  const holiday = closures.some(isWholeDay) ? null : holidayOn(date);

  const q = (d: string, prof = profFilter) => `/agenda?data=${d}${prof ? `&prof=${prof}` : ""}`;
  const active = appts.filter((a) => a.status !== "cancelado");
  const expected = active.filter((a) => a.status !== "faltou").reduce((s, a) => s + a.totalCents, 0);

  return (
    <>
      <PageHeader
        title="Agenda"
        actions={
          <>
            <ButtonLink href="/agenda/folgas" variant="secondary">
              Folgas e feriados
            </ButtonLink>
            <ButtonLink href={`/agenda/novo?data=${date}${profFilter ? `&prof=${profFilter}` : ""}`}>Novo agendamento</ButtonLink>
          </>
        }
      />

      <div className="mb-4 flex flex-wrap items-center gap-2">
        <div className="flex overflow-hidden rounded-md border border-slate-300 bg-white text-sm">
          <Link href={q(addDays(date, -1))} className="px-3 py-2 hover:bg-slate-50" aria-label="Dia anterior">
            ←
          </Link>
          <Link href={q(today)} className={cx("border-x border-slate-300 px-3 py-2 hover:bg-slate-50", date === today && "font-semibold")}>
            Hoje
          </Link>
          <Link href={q(addDays(date, 1))} className="px-3 py-2 hover:bg-slate-50" aria-label="Próximo dia">
            →
          </Link>
        </div>
        <form className="flex min-w-0 flex-wrap items-center gap-2" action="/agenda">
          <input
            type="date"
            name="data"
            defaultValue={date}
            aria-label="Data"
            className="rounded-md border border-slate-300 bg-white px-2 py-1.5 text-sm"
          />
          <select
            name="prof"
            defaultValue={profFilter ?? ""}
            aria-label="Profissional"
            className="max-w-full min-w-0 rounded-md border border-slate-300 bg-white px-2 py-1.5 text-sm"
          >
            <option value="">Todos os profissionais</option>
            {day.professionals.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
              </option>
            ))}
          </select>
          <button className="rounded-md border border-slate-300 bg-white px-3 py-1.5 text-sm hover:bg-slate-50">Ver</button>
        </form>
        <p className="ml-auto text-sm text-slate-600 first-letter:uppercase">{formatLongDate(date)}</p>
      </div>

      <div className="mb-4 flex flex-wrap gap-4 text-sm text-slate-600">
        <span>
          <strong className="text-slate-900">{active.length}</strong> agendamento(s)
        </span>
        {can(session, "faturamento") && (
          <span>
            Previsto: <strong className="text-slate-900">{formatMoney(expected)}</strong>
          </span>
        )}
      </div>

      {closures.map((b) => (
        <p key={b.id} className="mb-3 rounded-md border border-amber-300 bg-amber-50 px-3 py-2 text-sm text-amber-900">
          <strong>Agenda fechada:</strong> {blockLabel(b)} ({blockPeriod(b)}).{" "}
          <Link href={`/agenda/folgas/${b.id}`} className="font-medium underline">
            Alterar
          </Link>
        </p>
      ))}
      {holiday && date >= today && (
        <p className="mb-3 rounded-md border border-slate-200 bg-white px-3 py-2 text-sm text-slate-700">
          <strong>{holiday.name}</strong>
          {holiday.national ? " é feriado nacional" : " costuma ser feriado ou ponto facultativo"}, e a agenda está aberta.{" "}
          <Link href={`/agenda/folgas/nova?feriado=${date}`} className="font-medium text-emerald-700 underline">
            Fechar neste dia
          </Link>
        </p>
      )}

      {day.professionals.length === 0 ? (
        <EmptyState>
          Nenhum profissional cadastrado.{" "}
          <Link href="/profissionais/novo" className="font-medium text-emerald-700 hover:underline">
            Cadastre quem atende
          </Link>{" "}
          para começar a usar a agenda.
        </EmptyState>
      ) : (
        <Card className="overflow-x-auto p-0">
          <div className="flex">
            {/* Coluna das horas */}
            <div className="sticky left-0 z-20 w-14 shrink-0 border-r border-slate-200 bg-white">
              <div className="h-10 border-b border-slate-200" />
              <div className="relative" style={{ height }}>
                {hourMarks.map((m) => (
                  <span
                    key={m}
                    className="absolute right-2 -translate-y-1/2 text-xs text-slate-500"
                    style={{ top: (m - win.startMin) * PX_PER_MIN }}
                  >
                    {formatTime(m)}
                  </span>
                ))}
              </div>
            </div>

            {professionals.map((p) => {
              const ph = hours.filter((h) => h.professionalId === p.id);
              const pa = appts.filter((a) => a.professionalId === p.id);
              const blocks = blocksOn(day.blocks, p.id, date);
              const isBlocked = (startMin: number, endMin: number) => findBlock(blocks, p.id, date, { startMin, endMin }) !== null;
              const slots: number[] = [];
              for (const h of ph)
                for (let m = h.startMin; m + SLOT_MIN <= h.endMin; m += SLOT_MIN) if (!isBlocked(m, m + SLOT_MIN)) slots.push(m);
              return (
                <div key={p.id} className="min-w-48 flex-1 border-r border-slate-200 last:border-r-0 sm:min-w-40">
                  <div className="sticky top-0 flex h-10 items-center gap-2 border-b border-slate-200 bg-white px-3 text-sm font-medium">
                    <span className="h-3 w-3 shrink-0 rounded-full" style={{ backgroundColor: p.color }} />
                    <Link href={q(date, p.id)} className="truncate hover:underline">
                      {p.name}
                    </Link>
                  </div>
                  <div
                    className="relative bg-[repeating-linear-gradient(45deg,#f8fafc,#f8fafc_6px,#f1f5f9_6px,#f1f5f9_12px)]"
                    style={{ height }}
                  >
                    {/* Expediente (fundo branco) */}
                    {ph.map((h, i) => (
                      <div
                        key={i}
                        className="absolute inset-x-0 bg-white"
                        style={{ top: (h.startMin - win.startMin) * PX_PER_MIN, height: (h.endMin - h.startMin) * PX_PER_MIN }}
                      />
                    ))}
                    {/* Linhas de hora */}
                    {hourMarks.map((m) => (
                      <div key={m} className="absolute inset-x-0 border-t border-slate-100" style={{ top: (m - win.startMin) * PX_PER_MIN }} />
                    ))}
                    {/* Folga, férias e feriado */}
                    {blocks.map((b) => {
                      const i = blockInterval(b);
                      const top = Math.max(i.startMin, win.startMin);
                      const bottom = Math.min(i.endMin, win.endMin);
                      if (bottom <= top) return null;
                      return (
                        <RowLink
                          key={b.id}
                          href={`/agenda/folgas/${b.id}`}
                          title={`${blockLabel(b)} (${blockPeriod(b)})`}
                          className="absolute inset-x-0 overflow-hidden border-y border-amber-300 bg-amber-100/80 px-2 py-1 text-xs font-medium text-amber-900 hover:bg-amber-100"
                          style={{ top: (top - win.startMin) * PX_PER_MIN, height: (bottom - top) * PX_PER_MIN }}
                        >
                          {blockLabel(b)}
                        </RowLink>
                      );
                    })}
                    {/* Horários clicáveis para agendar */}
                    {slots.map((m) => (
                      <RowLink
                        key={m}
                        href={`/agenda/novo?data=${date}&hora=${formatTime(m)}&prof=${p.id}`}
                        className="group absolute inset-x-0 flex items-center px-2 text-xs text-transparent hover:bg-emerald-50 hover:text-emerald-700"
                        style={{ top: (m - win.startMin) * PX_PER_MIN, height: SLOT_MIN * PX_PER_MIN }}
                        aria-label={`Agendar com ${p.name} às ${formatTime(m)}`}
                      >
                        + {formatTime(m)}
                      </RowLink>
                    ))}
                    {/* Agendamentos */}
                    {pa.map((a) => {
                      const st = statusInfo(a.status);
                      const h = Math.max((a.endMin - a.startMin) * PX_PER_MIN, 22);
                      return (
                        <RowLink
                          key={a.id}
                          href={`/agenda/${a.id}`}
                          className={cx(
                            "absolute right-1 left-1 z-10 overflow-hidden rounded-md border border-l-4 px-2 py-0.5 text-xs shadow-sm hover:z-20 hover:shadow-md",
                            st.className,
                            (a.status === "cancelado" || a.status === "faltou") && "opacity-60",
                          )}
                          style={{
                            top: (a.startMin - win.startMin) * PX_PER_MIN,
                            height: h,
                            borderLeftColor: p.color,
                          }}
                          title={`${formatTime(a.startMin)}-${formatTime(a.endMin)} ${a.customerName} · ${a.services} · ${st.label}`}
                        >
                          <span className="font-semibold">{formatTime(a.startMin)}</span> {a.customerName}
                          {h > 34 && <span className="block truncate opacity-80">{a.services}</span>}
                          {h > 50 && (
                            <span className="block truncate opacity-80">
                              {st.label}
                              {a.saleId ? " · pago" : ""}
                            </span>
                          )}
                        </RowLink>
                      );
                    })}
                    {/* Linha de agora */}
                    {date === now.date && now.minutes >= win.startMin && now.minutes <= win.endMin && (
                      <div
                        className="pointer-events-none absolute inset-x-0 z-30 border-t-2 border-red-500"
                        style={{ top: (now.minutes - win.startMin) * PX_PER_MIN }}
                      />
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        </Card>
      )}

      <div className="mt-3 flex flex-wrap gap-3 text-xs text-slate-600">
        <span className="flex items-center gap-1">
          <span className="inline-block h-3 w-3 border border-slate-200 bg-[repeating-linear-gradient(45deg,#f8fafc,#f8fafc_3px,#e2e8f0_3px,#e2e8f0_6px)]" />
          fora do expediente
        </span>
        <span className="flex items-center gap-1">
          <span className="inline-block h-3 w-3 border border-amber-300 bg-amber-100" />
          folga ou feriado
        </span>
        {["agendado", "confirmado", "atendido", "faltou", "cancelado"].map((s) => (
          <span key={s} className={cx("rounded border px-1.5", statusInfo(s).className)}>
            {statusInfo(s).label}
          </span>
        ))}
      </div>
    </>
  );
}
