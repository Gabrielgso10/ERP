import Link from "next/link";
import { notFound } from "next/navigation";
import { requireAgenda } from "@/server/agenda-guard";
import { listProfessionals } from "@/server/agenda";
import { appointmentsInBlock, getScheduleBlock } from "@/server/schedule-blocks";
import { DeleteButton } from "@/components/delete-button";
import { Card, PageHeader } from "@/components/ui";
import { db } from "@/db";
import { formatDateTime, formatPhone } from "@/lib/format";
import { isUuid } from "@/lib/ids";
import { blockLabel } from "@/lib/schedule-blocks";
import { companyTerms } from "@/lib/segments";
import { BlockForm } from "../block-form";
import { deleteScheduleBlockAction } from "../actions";

export const metadata = { title: "Folga" };

export default async function BlockPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const { session, company } = await requireAgenda();
  const block = isUuid(id) ? await getScheduleBlock(session.companyId, id) : null;
  if (!block) notFound();
  const [professionals, booked] = await Promise.all([
    listProfessionals(session.companyId),
    appointmentsInBlock(db, session.companyId, block),
  ]);

  return (
    <>
      <PageHeader
        title={blockLabel(block)}
        actions={
          <DeleteButton
            action={deleteScheduleBlockAction.bind(null, block.id)}
            message="Excluir esta folga? Os horários dela voltam a ficar livres na agenda."
          />
        }
      />
      {booked.length > 0 && (
        <Card className="mb-6 max-w-3xl">
          <h2 className="font-semibold">Clientes marcados neste período ({booked.length})</h2>
          <p className="mb-2 text-sm text-slate-600">Abra cada um para remarcar, cancelar ou avisar pelo WhatsApp.</p>
          <ul className="divide-y divide-slate-100 text-sm">
            {booked.map((x) => (
              <li key={x.id} className="flex flex-wrap justify-between gap-x-4 py-2">
                <Link href={`/agenda/${x.id}`} prefetch={false} className="font-medium text-emerald-700 hover:underline">
                  {formatDateTime(x.startsAt)} · {x.customerName}
                </Link>
                <span className="text-slate-600">
                  {x.professionalName}
                  {x.customerPhone && ` · ${formatPhone(x.customerPhone)}`}
                </span>
              </li>
            ))}
          </ul>
        </Card>
      )}
      <BlockForm
        initial={block}
        professionals={professionals.filter((p) => p.active || p.id === block.professionalId).map((p) => ({ id: p.id, name: p.name }))}
        professionalLabel={companyTerms(company).profissional}
      />
    </>
  );
}
