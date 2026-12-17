import { requireAgenda } from "@/server/agenda-guard";
import { PageHeader } from "@/components/ui";
import { ProfessionalForm } from "../professional-form";

export const metadata = { title: "Novo profissional" };

export default async function NewProfessionalPage() {
  await requireAgenda();
  return (
    <>
      <PageHeader title="Novo profissional" />
      <ProfessionalForm />
    </>
  );
}
