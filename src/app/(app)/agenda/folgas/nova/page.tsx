import { requireAgenda } from "@/server/agenda-guard";
import { listProfessionals } from "@/server/agenda";
import { PageHeader } from "@/components/ui";
import { todayISO } from "@/lib/format";
import { isUuid } from "@/lib/ids";
import { holidayOn, isCalendarDate } from "@/lib/schedule-blocks";
import { companyTerms } from "@/lib/segments";
import { BlockForm, type BlockInitial } from "../block-form";

export const metadata = { title: "Nova folga" };

export default async function NewBlockPage({ searchParams }: { searchParams: Promise<{ feriado?: string; prof?: string }> }) {
  const { session, company } = await requireAgenda();
  const sp = await searchParams;
  const professionals = await listProfessionals(session.companyId, true);
  const holiday = isCalendarDate(sp.feriado) ? holidayOn(sp.feriado) : null;
  const initial: BlockInitial = holiday
    ? { startDate: holiday.date, kind: "feriado", description: holiday.name }
    : {
        startDate: todayISO(),
        // Sem escolha anterior, começa em uma pessoa: fechar para todos precisa ser intencional.
        professionalId: sp.prof && isUuid(sp.prof) ? sp.prof : professionals[0]?.id,
      };
  return (
    <>
      <PageHeader title={holiday ? "Fechar no feriado" : "Nova folga, férias ou feriado"} />
      <BlockForm
        initial={initial}
        professionals={professionals.map((p) => ({ id: p.id, name: p.name }))}
        professionalLabel={companyTerms(company).profissional}
      />
    </>
  );
}
