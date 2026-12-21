import { PageHeader } from "@/components/ui";
import { SupplierForm } from "../supplier-form";

export const metadata = { title: "Novo fornecedor" };

export default function NewSupplierPage() {
  return (
    <>
      <PageHeader title="Novo fornecedor" />
      <SupplierForm />
    </>
  );
}
