import Link from "next/link";
import { requireAgenda } from "@/server/agenda-guard";
import { Card, PageHeader } from "@/components/ui";
import { todayISO } from "@/lib/format";
import { parseTime, formatTime } from "@/lib/agenda";
import { isUuid } from "@/lib/ids";
import { AppointmentForm } from "../appointment-form";
import { loadFormOptions } from "../form-data";

export const metadata = { title: "Novo agendamento" };

export default async function NewAppointmentPage({
  searchParams,
}: {
  searchParams: Promise<{ data?: string; hora?: string; prof?: string; cliente?: string }>;
}) {
  const { session } = await requireAgenda();
  const sp = await searchParams;
  const customerId = sp.cliente && isUuid(sp.cliente) ? sp.cliente : undefined;
  const opts = await loadFormOptions(session.companyId, customerId);
  const date = sp.data && /^\d{4}-\d{2}-\d{2}$/.test(sp.data) ? sp.data : todayISO();
  const hora = parseTime(sp.hora);

  if (opts.professionals.length === 0) {
    return (
      <>
        <PageHeader title="Novo agendamento" />
        <Card className="max-w-xl text-sm">
          Cadastre pelo menos um profissional (com o expediente) antes de agendar.{" "}
          <Link href="/profissionais/novo" className="font-medium text-emerald-700 hover:underline">
            Cadastrar profissional
          </Link>
        </Card>
      </>
    );
  }

  return (
    <>
      <PageHeader title="Novo agendamento" />
      <AppointmentForm
        initial={{
          date,
          time: hora != null ? formatTime(hora) : undefined,
          professionalId: sp.prof && isUuid(sp.prof) ? sp.prof : undefined,
        }}
        {...opts}
        cancelHref={`/agenda?data=${date}`}
      />
    </>
  );
}
