import { notFound } from "next/navigation";
import { requireSession } from "@/server/auth";
import { getCustomer } from "@/server/customers";
import { PageHeader } from "@/components/ui";
import { DeleteButton } from "@/components/delete-button";
import { isUuid } from "@/lib/ids";
import { CustomerForm } from "../customer-form";
import { deleteCustomer } from "../actions";

export default async function EditCustomerPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const session = await requireSession();
  const customer = isUuid(id) ? await getCustomer(session.companyId, id) : null;
  if (!customer) notFound();

  return (
    <>
      <PageHeader title={customer.name} actions={<DeleteButton action={deleteCustomer.bind(null, customer.id)} />} />
      <CustomerForm customer={customer} />
    </>
  );
}
