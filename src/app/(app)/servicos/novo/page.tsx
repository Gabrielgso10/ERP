import { requirePermission } from "@/server/auth";
import { categorySuggestions } from "@/server/setup";
import { PageHeader } from "@/components/ui";
import { ServiceForm } from "../service-form";

export const metadata = { title: "Novo serviço" };

export default async function NewServicePage() {
  const session = await requirePermission("servicos");
  const categories = await categorySuggestions(session.companyId, "servico");
  return (
    <>
      <PageHeader title="Novo serviço" />
      <ServiceForm categories={categories} />
    </>
  );
}
