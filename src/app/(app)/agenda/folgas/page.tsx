import Link from "next/link";
import { db } from "@/db";
import { requireAgenda } from "@/server/agenda-guard";
import { blocksBetween, countScheduleBlocks, listScheduleBlocks } from "@/server/schedule-blocks";
import { Pagination } from "@/components/pagination";
import { RowLink } from "@/components/row-link";
import { ButtonLink, Card, EmptyState, PageHeader, cx } from "@/components/ui";
import { formatLongDate } from "@/lib/agenda";
import { todayISO } from "@/lib/format";
import { pageNumber, pageWindow } from "@/lib/pagination";
import { blockLabel, blockPeriod, isWholeDay, upcomingHolidays } from "@/lib/schedule-blocks";

export const metadata = { title: "Folgas e feriados" };

export default async function BlocksPage({ searchParams }: { searchParams: Promise<{ ver?: string; pagina?: string }> }) {
  const { session } = await requireAgenda();
  const sp = await searchParams;
  const past = sp.ver === "passadas";
  const page = pageNumber(sp.pagina);
  const holidays = upcomingHolidays(todayISO());
  const [rows, total, around] = await Promise.all([
    listScheduleBlocks(session.companyId, past, pageWindow(page)),
    countScheduleBlocks(session.companyId, past),
    blocksBetween(db, session.companyId, holidays[0].date, holidays[holidays.length - 1].date),
  ]);
  const closed = around.filter((b) => b.professionalId === null && isWholeDay(b));

  return (
    <>
      <PageHeader
        title="Folgas e feriados"
        actions={
          <>
            <ButtonLink href="/agenda" variant="secondary">
              Voltar para a agenda
            </ButtonLink>
            <ButtonLink href="/agenda/folgas/nova">Nova folga</ButtonLink>
          </>
        }
      />

      {!past && (
        <Card className="mb-6">
          <h2 className="font-semibold">Próximos feriados</h2>
          <p className="mb-2 text-sm text-slate-600">
            A agenda continua aberta até você fechar. Feriados da sua cidade não aparecem aqui: cadastre em Nova folga.
          </p>
          <ul className="grid gap-x-8 text-sm lg:grid-cols-2">
            {holidays.map((h) => {
              const block = closed.find((b) => b.startDate <= h.date && h.date <= b.endDate);
              return (
                <li key={h.date} className="flex items-center justify-between gap-3 border-b border-slate-100 py-2">
                  <span className="min-w-0">
                    <span className="block font-medium">
                      {h.name}
                      {!h.national && <span className="font-normal text-slate-500"> (facultativo)</span>}
                    </span>
                    <span className="block text-slate-600 first-letter:uppercase">
                      {formatLongDate(h.date)} de {h.date.slice(0, 4)}
                    </span>
                  </span>
                  {block ? (
                    <Link href={`/agenda/folgas/${block.id}`} className="shrink-0 rounded-full bg-amber-100 px-2 py-0.5 text-xs font-medium text-amber-800">
                      Fechado
                    </Link>
                  ) : (
                    <Link
                      href={`/agenda/folgas/nova?feriado=${h.date}`}
                      prefetch={false}
                      className="shrink-0 font-medium text-emerald-700 hover:underline"
                      aria-label={`Fechar em ${h.name}`}
                    >
                      Fechar neste dia
                    </Link>
                  )}
                </li>
              );
            })}
          </ul>
        </Card>
      )}

      <nav className="mb-3 flex gap-4 text-sm" aria-label="Período">
        {[
          { href: "/agenda/folgas", label: "Atuais e futuras", on: !past },
          { href: "/agenda/folgas?ver=passadas", label: "Passadas", on: past },
        ].map((t) => (
          <Link
            key={t.href}
            href={t.href}
            aria-current={t.on ? "page" : undefined}
            className={cx("border-b-2 pb-1", t.on ? "border-emerald-600 font-semibold" : "border-transparent text-slate-600 hover:text-slate-900")}
          >
            {t.label}
          </Link>
        ))}
      </nav>

      {rows.length === 0 ? (
        <EmptyState>{past ? "Nenhuma folga passada." : "Nenhuma folga, férias ou feriado cadastrado."}</EmptyState>
      ) : (
        <div className="table-card">
          <table className="w-full text-left text-sm">
            <thead className="bg-slate-50 text-slate-600">
              <tr>
                <th className="px-4 py-2">Motivo</th>
                <th className="px-4 py-2">Quem</th>
                <th className="px-4 py-2">Período</th>
                <th className="px-4 py-2">Clientes marcados</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {rows.map((b) => (
                <tr key={b.id} className="hover:bg-slate-50">
                  <td data-main className="px-4 py-2">
                    <RowLink href={`/agenda/folgas/${b.id}`} className="font-medium text-emerald-700 hover:underline">
                      {blockLabel(b)}
                    </RowLink>
                  </td>
                  <td data-label="Quem" className="px-4 py-2">{b.professionalName ?? "Todos"}</td>
                  <td data-label="Período" className="px-4 py-2 tabular-nums">{blockPeriod(b)}</td>
                  <td data-label="Clientes marcados" className={cx("px-4 py-2 tabular-nums", b.booked > 0 && "font-semibold text-amber-800")}>
                    {b.booked}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      <Pagination basePath="/agenda/folgas" params={{ ver: past ? "passadas" : undefined }} page={page} total={total} />
    </>
  );
}
