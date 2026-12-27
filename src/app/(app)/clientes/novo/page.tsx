import { requirePermission } from "@/server/auth";
import { PageHeader } from "@/components/ui";
import { CustomerForm } from "../customer-form";

export const metadata = { title: "Novo cliente" };

export default async function NewCustomerPage() {
  await requirePermission("clientes");
  return (
    <>
      <PageHeader title="Novo cliente" />
      <CustomerForm />
    </>
  );
}
