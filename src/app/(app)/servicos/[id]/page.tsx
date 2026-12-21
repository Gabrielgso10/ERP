import { notFound } from "next/navigation";
import { requireSession } from "@/server/auth";
import { getService } from "@/server/services";
import { categorySuggestions } from "@/server/setup";
import { Card, PageHeader } from "@/components/ui";
import { isManager } from "@/lib/permissions";
import { formatMoney } from "@/lib/format";
import { DeleteButton } from "@/components/delete-button";
import { isUuid } from "@/lib/ids";
import { ServiceForm } from "../service-form";
import { deleteService } from "../actions";

export default async function EditServicePage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const session = await requireSession();
  const service = isUuid(id) ? await getService(session.companyId, id) : null;
  if (!service) notFound();
  const categories = await categorySuggestions(session.companyId, "servico");

  return (
    <>
      <PageHeader title={service.name} actions={isManager(session.role) ? <DeleteButton action={deleteService.bind(null, service.id)} /> : undefined} />
      {isManager(session.role) ? (
        <ServiceForm service={service} categories={categories} />
      ) : (
        <ReadOnly
          rows={[
            ["Preço", formatMoney(service.priceCents)],
            ["Duração", `${service.durationMin} min`],
            ["Categoria", service.category ?? "—"],
          ]}
        />
      )}
    </>
  );
}

/** Funcionário só consulta: preço e cadastro são do dono ou do gerente. */
function ReadOnly({ rows }: { rows: [string, string][] }) {
  return (
    <Card className="max-w-xl">
      <dl className="grid grid-cols-2 gap-2 text-sm">
        {rows.map(([k, v]) => (
          <div key={k} className="contents">
            <dt className="text-slate-500">{k}</dt>
            <dd className="text-right">{v}</dd>
          </div>
        ))}
      </dl>
      <p className="mt-4 text-xs text-slate-500">Só o dono ou o gerente altera este cadastro.</p>
    </Card>
  );
}
