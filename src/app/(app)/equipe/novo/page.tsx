import { requirePermission } from "@/server/auth";
import { listFunctions } from "@/server/functions";
import { PageHeader } from "@/components/ui";
import { covers, effectivePermissions } from "@/lib/permissions";
import { NewMemberForm } from "../member-form";

export const metadata = { title: "Novo usuário" };

export default async function NewMemberPage() {
  const session = await requirePermission("equipe");
  const functions = (await listFunctions(session.companyId)).filter((f) => covers(session, f.permissions));
  return (
    <>
      <PageHeader title="Novo usuário" />
      <NewMemberForm canOwner={session.role === "owner"} functions={functions} allowed={effectivePermissions(session)} />
    </>
  );
}
