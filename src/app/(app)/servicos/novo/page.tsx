import { PageHeader } from "@/components/ui";
import { ServiceForm } from "../service-form";

export const metadata = { title: "Novo serviço" };

export default function NewServicePage() {
  return (
    <>
      <PageHeader title="Novo serviço" />
      <ServiceForm />
    </>
  );
}
