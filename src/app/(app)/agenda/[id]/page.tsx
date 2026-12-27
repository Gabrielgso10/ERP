import Link from "next/link";
import { notFound } from "next/navigation";
import { requireAgenda } from "@/server/agenda-guard";
import { getAppointment } from "@/server/agenda";
import { ButtonLink, Card, PageHeader, cx } from "@/components/ui";
import { formatMoney, formatPhone } from "@/lib/format";
import { canCharge, canEdit, formatLongDate, formatTime, nextStatuses, statusInfo, toLocal } from "@/lib/agenda";
import { can } from "@/lib/permissions";
import { isUuid } from "@/lib/ids";
import { AppointmentForm } from "../appointment-form";
import { loadFormOptions } from "../form-data";
import { StatusButtons } from "./status-buttons";

export const metadata = { title: "Agendamento" };

export default async function AppointmentPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const { session } = await requireAgenda();
  const data = isUuid(id) ? await getAppointment(session.companyId, id) : null;
  if (!data) notFound();

  const { appt, services, professionalName, professionalColor } = data;
  const start = toLocal(appt.startsAt);
  const end = toLocal(appt.endsAt);
  const st = statusInfo(appt.status);
  const hasSale = !!appt.saleId;
  const editable = canEdit(appt.status, hasSale);
  const opts = editable ? await loadFormOptions(session.companyId, appt.customerId) : null;
  const durationMin = Math.round((appt.endsAt.getTime() - appt.startsAt.getTime()) / 60000);
  const sumDuration = services.reduce((s, x) => s + x.durationMin, 0);

  const phone = appt.customerPhone?.replace(/\D/g, "");
  const waText = `Olá, ${appt.customerName.split(" ")[0]}! Confirmando seu horário ${formatLongDate(start.date)} às ${formatTime(start.minutes)} com ${professionalName}. Podemos confirmar?`;
  const waLink = phone ? `https://wa.me/${phone.length <= 11 ? "55" : ""}${phone}?text=${encodeURIComponent(waText)}` : null;

  return (
    <>
      <PageHeader
        title={appt.customerName}
        actions={
          <ButtonLink href={`/agenda?data=${start.date}`} variant="secondary">
            Ver na agenda
          </ButtonLink>
        }
      />

      <div className="mb-6 grid gap-4 lg:grid-cols-3">
        <Card className="lg:col-span-2">
          <div className="mb-3 flex flex-wrap items-center gap-2">
            <span className={cx("rounded-full border px-2 py-0.5 text-xs font-medium", st.className)}>{st.label}</span>
            {hasSale &&
              (can(session, "faturamento") ? (
                <Link href={`/vendas/${appt.saleId}`} className="rounded-full bg-emerald-600 px-2 py-0.5 text-xs font-medium text-white">
                  Pago · venda nº {data.saleNumber}
                </Link>
              ) : (
                <span className="rounded-full bg-emerald-600 px-2 py-0.5 text-xs font-medium text-white">Pago · venda nº {data.saleNumber}</span>
              ))}
          </div>
          <dl className="grid gap-x-6 gap-y-2 text-sm sm:grid-cols-2">
            <div>
              <dt className="text-slate-500">Quando</dt>
              <dd className="font-medium first-letter:uppercase">
                {formatLongDate(start.date)}, {formatTime(start.minutes)} às {formatTime(end.minutes)}
              </dd>
            </div>
            <div>
              <dt className="text-slate-500">Profissional</dt>
              <dd className="flex items-center gap-2 font-medium">
                <span className="h-3 w-3 rounded-full" style={{ backgroundColor: professionalColor }} />
                {professionalName}
              </dd>
            </div>
            <div>
              <dt className="text-slate-500">Cliente</dt>
              <dd className="font-medium">
                {appt.customerId && !can(session, "clientes") ? (
                  appt.customerName
                ) : appt.customerId ? (
                  <Link href={`/clientes/${appt.customerId}`} className="text-emerald-700 hover:underline">
                    {appt.customerName}
                  </Link>
                ) : (
                  <>
                    {appt.customerName} <span className="text-xs font-normal text-slate-500">(sem cadastro)</span>
                  </>
                )}
              </dd>
            </div>
            <div>
              <dt className="text-slate-500">Telefone</dt>
              <dd className="font-medium">
                {appt.customerPhone ? formatPhone(appt.customerPhone) : "—"}
                {waLink && (
                  <a href={waLink} target="_blank" rel="noreferrer" className="ml-2 text-xs text-emerald-700 hover:underline">
                    Enviar confirmação no WhatsApp
                  </a>
                )}
              </dd>
            </div>
            {appt.notes && (
              <div className="sm:col-span-2">
                <dt className="text-slate-500">Observação</dt>
                <dd>{appt.notes}</dd>
              </div>
            )}
          </dl>
          <table className="mt-4 w-full text-sm">
            <thead className="text-left text-slate-500">
              <tr>
                <th className="py-1">Serviço</th>
                <th className="py-1 text-right">Duração</th>
                <th className="py-1 text-right">Preço</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {services.map((s) => (
                <tr key={s.id}>
                  <td data-main className="py-1">{s.description}</td>
                  <td data-label="Duração" className="py-1 text-right">{s.durationMin} min</td>
                  <td data-label="Preço" className="py-1 text-right">{formatMoney(s.priceCents)}</td>
                </tr>
              ))}
            </tbody>
            <tfoot className="font-semibold">
              <tr>
                <td className="py-1">Total previsto</td>
                <td className="py-1 text-right">{durationMin} min</td>
                <td className="py-1 text-right">{formatMoney(appt.totalCents)}</td>
              </tr>
            </tfoot>
          </table>
        </Card>

        <Card className="flex flex-col gap-4">
          <h2 className="font-semibold">Ações</h2>
          {canCharge(appt.status, hasSale) && can(session, "vender") && (
            <ButtonLink href={`/pdv?agendamento=${appt.id}`} className="py-3 text-base">
              Cobrar no PDV
            </ButtonLink>
          )}
          <StatusButtons id={appt.id} options={nextStatuses(appt.status, hasSale)} />
          {hasSale && (
            <p className="text-xs text-slate-500">
              Atendimento já cobrado. Para alterar, cancele a venda nº {data.saleNumber}; o agendamento volta a poder ser cobrado.
            </p>
          )}
          {appt.status === "cancelado" && (
            <ButtonLink
              href={`/agenda/novo?data=${start.date}&prof=${appt.professionalId}${appt.customerId ? `&cliente=${appt.customerId}` : ""}`}
              variant="secondary"
            >
              Remarcar (novo agendamento)
            </ButtonLink>
          )}
        </Card>
      </div>

      {editable && opts && (
        <>
          <h2 className="mb-3 text-lg font-semibold">Remarcar ou alterar</h2>
          <AppointmentForm
            initial={{
              id: appt.id,
              professionalId: appt.professionalId,
              date: start.date,
              time: formatTime(start.minutes),
              customerName: appt.customerName,
              customerPhone: appt.customerPhone,
              serviceIds: services.map((s) => s.serviceId).filter((x): x is string => !!x),
              durationMin: durationMin !== sumDuration ? durationMin : null,
              notes: appt.notes,
            }}
            {...opts}
            cancelHref={`/agenda?data=${start.date}`}
          />
        </>
      )}
    </>
  );
}
