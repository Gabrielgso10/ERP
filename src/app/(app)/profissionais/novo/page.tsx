import { requireAgenda } from "@/server/agenda-guard";
import { PageHeader } from "@/components/ui";
import { isManager } from "@/lib/permissions";
import { ProfessionalForm } from "../professional-form";

export const metadata = { title: "Novo profissional" };

export default async function NewProfessionalPage() {
  const { session } = await requireAgenda();
  return (
    <>
      <PageHeader title="Novo profissional" />
      <ProfessionalForm showCommission={isManager(session.role)} />
    </>
  );
}
