import Link from "next/link";
import { notFound } from "next/navigation";
import { getCurrentCompany, requirePermission } from "@/server/auth";
import { getCustomer } from "@/server/customers";
import { listCustomerAppointments } from "@/server/agenda";
import {
  customerAppointmentStats,
  customerFavorites,
  customerOpenReceivables,
  customerSales,
  customerSalesSummary,
} from "@/server/customer-history";
import { creditSummary } from "@/server/credit";
import { ButtonLink, Card, FormMessage, PageHeader, cx } from "@/components/ui";
import { DeleteButton } from "@/components/delete-button";
import { isUuid } from "@/lib/ids";
import { can } from "@/lib/permissions";
import { companyTerms, hasModule } from "@/lib/segments";
import { formatDateTime, formatMoney, todayISO } from "@/lib/format";
import { formatDate, formatDayMonth } from "@/lib/finance";
import { birthdayInfo, birthdayLabel, birthdayMessage, whatsappLink } from "@/lib/customers";
import { statusInfo } from "@/lib/agenda";
import { CustomerForm } from "../customer-form";
import { deleteCustomer } from "../actions";

function Stat({ label, value, sub }: { label: string; value: string; sub?: React.ReactNode }) {
  return (
    <Card className="p-4">
      <p className="text-xs text-slate-500">{label}</p>
      <p className="text-lg font-semibold text-slate-900">{value}</p>
      {sub && <p className="text-xs text-slate-500">{sub}</p>}
    </Card>
  );
}

export default async function CustomerPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ aba?: string; erro?: string }>;
}) {
  const { id } = await params;
  const { aba, erro } = await searchParams;
  const session = await requirePermission("clientes");
  const company = await getCurrentCompany();
  const customer = isUuid(id) ? await getCustomer(session.companyId, id) : null;
  if (!customer) notFound();

  const t = companyTerms(company);
  const agenda = hasModule(company, "agenda");
  const finance = hasModule(company, "financeiro") && can(session, "financeiro");
  // Sem ver faturamento: aparece o que o cliente levou e quando, sem valores.
  const money = can(session, "faturamento");
  const tab = aba === "dados" ? "dados" : "historico";
  const today = todayISO();

  const [summary, sales, favorites, apptStats, appts, receivables, credit] = await Promise.all([
    customerSalesSummary(session.companyId, customer.id),
    customerSales(session.companyId, customer.id),
    customerFavorites(session.companyId, customer.id),
    agenda ? customerAppointmentStats(session.companyId, customer.id) : null,
    agenda ? listCustomerAppointments(session.companyId, customer.id) : [],
    finance ? customerOpenReceivables(session.companyId, customer.id) : [],
    can(session, "crediario") ? creditSummary(session.companyId, customer.id) : null,
  ]);
  const bday = birthdayInfo(customer.birthDate, today);
  const wa = bday && bday.inDays <= 7 ? whatsappLink(customer.phone, birthdayMessage(customer.name, company.tradeName ?? company.name)) : null;
  const openTotal = receivables.reduce((acc, r) => acc + r.amountCents, 0);

  return (
    <>
      <PageHeader
        title={customer.name}
        actions={
          <>
            {agenda && can(session, "agenda") && <ButtonLink href={`/agenda/novo?cliente=${customer.id}`}>Agendar</ButtonLink>}
            {can(session, "excluir") && <DeleteButton action={deleteCustomer.bind(null, customer.id)} />}
          </>
        }
      />

      {erro === "crediario" && (
        <div className="mb-4">
          <FormMessage message="Este cliente tem parcelas do crediário em aberto e não pode ser excluído. Receba ou encerre as parcelas antes." />
        </div>
      )}
      {credit && credit.openCents > 0 && (
        <p className={cx("mb-4 rounded-md px-4 py-3 text-sm", credit.overdueCents > 0 ? "bg-red-50 text-red-800" : "bg-amber-50 text-amber-900")}>
          Deve {formatMoney(credit.openCents)} no crediário{credit.overdueCents > 0 && `, ${formatMoney(credit.overdueCents)} em atraso`}.{" "}
          <Link href={`/crediario/${customer.id}`} className="font-medium underline">
            Ver e receber parcelas
          </Link>
        </p>
      )}
      {bday && bday.inDays <= 7 && (
        <p className="mb-4 flex flex-wrap items-center gap-3 rounded-md bg-amber-50 px-4 py-3 text-sm text-amber-900">
          🎂 {bday.inDays === 0 ? `Faz ${bday.turning} anos hoje!` : `Faz ${bday.turning} anos ${birthdayLabel(bday).toLowerCase()} (${formatDate(bday.nextDate)}).`}
          {wa && (
            <a href={wa} target="_blank" rel="noopener noreferrer" className="font-medium text-emerald-700 underline">
              Mandar parabéns no WhatsApp
            </a>
          )}
        </p>
      )}

      <div className="mb-6 flex gap-1 border-b border-slate-200 text-sm">
        {[
          { key: "historico", label: "Histórico" },
          { key: "dados", label: "Dados cadastrais" },
        ].map((x) => (
          <Link
            key={x.key}
            href={x.key === "historico" ? `/clientes/${customer.id}` : `/clientes/${customer.id}?aba=dados`}
            className={cx(
              "tap -mb-px border-b-2 px-4 py-2",
              tab === x.key ? "border-emerald-600 font-medium text-emerald-800" : "border-transparent text-slate-600 hover:text-slate-900",
            )}
          >
            {x.label}
          </Link>
        ))}
      </div>

      {tab === "dados" ? (
        <CustomerForm customer={customer} />
      ) : (
        <div className="flex max-w-4xl flex-col gap-6">
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            {money ? (
              <>
                <Stat label="Total gasto" value={formatMoney(summary.totalCents)} sub={`${summary.count} compra(s)`} />
                <Stat label="Ticket médio" value={formatMoney(summary.ticketCents)} />
              </>
            ) : (
              <Stat label="Compras" value={String(summary.count)} />
            )}
            <Stat
              label="Última visita"
              value={summary.lastDate ? formatDate(summary.lastDate) : "—"}
              sub={summary.firstDate ? `${t.cliente} desde ${formatDate(summary.firstDate)}` : `Ainda não comprou`}
            />
            <Stat
              label="Aniversário"
              value={bday ? formatDayMonth(customer.birthDate!) : "—"}
              sub={bday ? `${bday.age} anos · próximo ${birthdayLabel(bday).toLowerCase()}` : <Link href={`/clientes/${customer.id}?aba=dados`} className="underline">Cadastrar data</Link>}
            />
          </div>

          {apptStats && (
            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
              <Stat label="Atendimentos" value={String(apptStats.done)} sub={apptStats.favoritePro ? `Mais com ${apptStats.favoritePro}` : undefined} />
              <Stat label="Próximos horários" value={String(apptStats.upcoming)} />
              <Stat label="Faltas" value={String(apptStats.noShow)} sub={apptStats.canceled ? `${apptStats.canceled} cancelado(s)` : undefined} />
              {finance && <Stat label="A receber em aberto" value={formatMoney(openTotal)} />}
            </div>
          )}
          {!apptStats && finance && openTotal > 0 && (
            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
              <Stat label="A receber em aberto" value={formatMoney(openTotal)} />
            </div>
          )}

          {customer.notes && (
            <Card className="text-sm">
              <h2 className="mb-1 font-semibold">Observações</h2>
              <p className="whitespace-pre-line text-slate-700">{customer.notes}</p>
            </Card>
          )}

          {favorites.length > 0 && (
            <Card>
              <h2 className="mb-3 font-semibold">O que mais leva</h2>
              <ul className="divide-y divide-slate-100 text-sm">
                {favorites.map((f) => (
                  <li key={`${f.kind}-${f.description}`} className="flex justify-between gap-2 py-2">
                    <span>
                      {f.description} <span className="text-xs text-slate-400">{f.kind === "service" ? t.servico.toLowerCase() : "produto"}</span>
                    </span>
                    <span className="text-slate-600">
                      {f.times}x{money && ` · ${formatMoney(f.totalCents)}`}
                    </span>
                  </li>
                ))}
              </ul>
            </Card>
          )}

          <Card>
            <h2 className="mb-3 font-semibold">Compras</h2>
            {sales.length === 0 ? (
              <p className="text-sm text-slate-500">Nenhuma compra ainda. Escolha o {t.cliente.toLowerCase()} no PDV para registrar.</p>
            ) : (
              <ul className="divide-y divide-slate-100 text-sm">
                {sales.map((s) => (
                  <li key={s.id} className="flex items-start justify-between gap-3 py-2">
                    <span>
                      {money ? (
                        <Link href={`/vendas/${s.id}`} className="font-medium text-emerald-700 hover:underline">
                          #{s.number} · {formatDateTime(s.createdAt)}
                        </Link>
                      ) : (
                        <span className="font-medium">
                          #{s.number} · {formatDateTime(s.createdAt)}
                        </span>
                      )}
                      <span className="block text-slate-500">
                        {s.items}
                        {s.professionalName ? ` · com ${s.professionalName}` : ""}
                      </span>
                    </span>
                    <span className={cx("whitespace-nowrap", s.status === "canceled" ? "text-slate-400 line-through" : "text-slate-700")}>
                      {money ? formatMoney(s.totalCents) : s.status === "canceled" ? "cancelada" : ""}
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </Card>

          {agenda && (
            <Card>
              <h2 className="mb-3 font-semibold">Atendimentos na {t.agenda.toLowerCase()}</h2>
              {appts.length === 0 ? (
                <p className="text-sm text-slate-500">Nenhum {t.agendamento.toLowerCase()} ainda.</p>
              ) : (
                <ul className="divide-y divide-slate-100 text-sm">
                  {appts.map((a) => (
                    <li key={a.id} className="flex items-center justify-between gap-2 py-2">
                      <Link href={can(session, "agenda") ? `/agenda/${a.id}` : `/clientes/${customer.id}`} className="hover:underline">
                        {formatDateTime(a.startsAt)} · {a.professionalName}
                      </Link>
                      <span className="flex items-center gap-2">
                        <span className="text-slate-600">{formatMoney(a.totalCents)}</span>
                        <span className={cx("rounded-full border px-2 py-0.5 text-xs", statusInfo(a.status).className)}>
                          {statusInfo(a.status).label}
                        </span>
                      </span>
                    </li>
                  ))}
                </ul>
              )}
            </Card>
          )}

          {receivables.length > 0 && (
            <Card>
              <h2 className="mb-3 font-semibold">Contas a receber em aberto</h2>
              <ul className="divide-y divide-slate-100 text-sm">
                {receivables.map((r) => (
                  <li key={r.id} className="flex justify-between gap-2 py-2">
                    <Link href={`/financeiro/${r.id}`} className="hover:underline">
                      {r.description} · vence {formatDate(r.dueDate)}
                    </Link>
                    <span className={cx(r.dueDate < today ? "text-red-600" : "text-slate-700")}>{formatMoney(r.amountCents)}</span>
                  </li>
                ))}
              </ul>
            </Card>
          )}
        </div>
      )}
    </>
  );
}
