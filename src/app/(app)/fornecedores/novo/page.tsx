import { PageHeader } from "@/components/ui";
import { requirePermission } from "@/server/auth";
import { SupplierForm } from "../supplier-form";

export const metadata = { title: "Novo fornecedor" };

export default async function NewSupplierPage() {
  await requirePermission("compras");
  return (
    <>
      <PageHeader title="Novo fornecedor" />
      <SupplierForm />
    </>
  );
}
