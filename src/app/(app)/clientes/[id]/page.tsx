import Link from "next/link";
import { notFound } from "next/navigation";
import { getCurrentCompany, requireSession } from "@/server/auth";
import { getCustomer } from "@/server/customers";
import { listCustomerAppointments } from "@/server/agenda";
import { ButtonLink, Card, PageHeader, cx } from "@/components/ui";
import { DeleteButton } from "@/components/delete-button";
import { isUuid } from "@/lib/ids";
import { hasAgenda } from "@/lib/config";
import { formatDateTime, formatMoney } from "@/lib/format";
import { statusInfo } from "@/lib/agenda";
import { CustomerForm } from "../customer-form";
import { deleteCustomer } from "../actions";

export default async function EditCustomerPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const session = await requireSession();
  const company = await getCurrentCompany();
  const customer = isUuid(id) ? await getCustomer(session.companyId, id) : null;
  if (!customer) notFound();
  const agenda = hasAgenda(company.segment);
  const appts = agenda ? await listCustomerAppointments(session.companyId, customer.id) : [];

  return (
    <>
      <PageHeader
        title={customer.name}
        actions={
          <>
            {agenda && <ButtonLink href={`/agenda/novo?cliente=${customer.id}`}>Agendar</ButtonLink>}
            <DeleteButton action={deleteCustomer.bind(null, customer.id)} />
          </>
        }
      />
      <CustomerForm customer={customer} />
      {agenda && (
        <Card className="mt-8 max-w-3xl">
          <h2 className="mb-3 font-semibold">Agendamentos</h2>
          {appts.length === 0 ? (
            <p className="text-sm text-slate-500">Nenhum agendamento ainda.</p>
          ) : (
            <ul className="divide-y divide-slate-100 text-sm">
              {appts.map((a) => (
                <li key={a.id} className="flex items-center justify-between gap-2 py-2">
                  <Link href={`/agenda/${a.id}`} className="hover:underline">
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
    </>
  );
}
