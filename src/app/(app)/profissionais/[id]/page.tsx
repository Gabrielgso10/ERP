import { notFound } from "next/navigation";
import { requireAgenda } from "@/server/agenda-guard";
import { getProfessional } from "@/server/agenda";
import { PageHeader } from "@/components/ui";
import { DeleteButton } from "@/components/delete-button";
import { isUuid } from "@/lib/ids";
import { isManager } from "@/lib/permissions";
import { ProfessionalForm } from "../professional-form";
import { deleteProfessionalAction } from "../actions";

export default async function EditProfessionalPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const { session } = await requireAgenda();
  const professional = isUuid(id) ? await getProfessional(session.companyId, id) : null;
  if (!professional) notFound();

  return (
    <>
      <PageHeader
        title={professional.name}
        actions={<DeleteButton action={deleteProfessionalAction.bind(null, professional.id)} label="Excluir (ou desativar)" />}
      />
      <p className="mb-4 text-sm text-slate-500">
        Se este profissional já tiver agendamentos, ele é só desativado para manter o histórico.
      </p>
      <ProfessionalForm professional={professional} showCommission={isManager(session.role)} />
    </>
  );
}
