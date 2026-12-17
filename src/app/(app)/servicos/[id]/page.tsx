import { notFound } from "next/navigation";
import { requireSession } from "@/server/auth";
import { getService } from "@/server/services";
import { PageHeader } from "@/components/ui";
import { DeleteButton } from "@/components/delete-button";
import { isUuid } from "@/lib/ids";
import { ServiceForm } from "../service-form";
import { deleteService } from "../actions";

export default async function EditServicePage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const session = await requireSession();
  const service = isUuid(id) ? await getService(session.companyId, id) : null;
  if (!service) notFound();

  return (
    <>
      <PageHeader title={service.name} actions={<DeleteButton action={deleteService.bind(null, service.id)} />} />
      <ServiceForm service={service} />
    </>
  );
}
