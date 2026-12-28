import { notFound } from "next/navigation";
import { requireAgenda } from "@/server/agenda-guard";
import { getProfessional } from "@/server/agenda";
import { ButtonLink, PageHeader } from "@/components/ui";
import { DeleteButton } from "@/components/delete-button";
import { isUuid } from "@/lib/ids";
import { can } from "@/lib/permissions";
import { ProfessionalForm } from "../professional-form";
import { deleteProfessionalAction } from "../actions";

export default async function EditProfessionalPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const { session } = await requireAgenda();
  const professional = isUuid(id) ? await getProfessional(session.companyId, id) : null;
  if (!professional) notFound();

  // Ocultar os campos no JSX não remove as taxas dos dados enviados ao navegador.
  const showCommission = can(session, "comissoes");
  const { commissionBps, productCommissionBps, ...profile } = professional;
  const visible = showCommission ? { ...profile, commissionBps, productCommissionBps } : profile;

  return (
    <>
      <PageHeader
        title={professional.name}
        actions={
          <>
            <ButtonLink href={`/agenda/folgas/nova?prof=${professional.id}`} variant="secondary">
              Marcar folga ou férias
            </ButtonLink>
            <DeleteButton action={deleteProfessionalAction.bind(null, professional.id)} label="Excluir (ou desativar)" />
          </>
        }
      />
      <p className="mb-4 text-sm text-slate-500">
        Se este profissional já tiver agendamentos ou vendas, ele é só desativado para manter o histórico.
      </p>
      <ProfessionalForm professional={visible} showCommission={showCommission} />
    </>
  );
}
