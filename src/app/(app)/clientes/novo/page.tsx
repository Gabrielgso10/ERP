import { PageHeader } from "@/components/ui";
import { CustomerForm } from "../customer-form";

export const metadata = { title: "Novo cliente" };

export default function NewCustomerPage() {
  return (
    <>
      <PageHeader title="Novo cliente" />
      <CustomerForm />
    </>
  );
}
