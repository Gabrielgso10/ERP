import { requireManager } from "@/server/auth";
import { PageHeader } from "@/components/ui";
import { NewMemberForm } from "../member-form";

export const metadata = { title: "Nova pessoa na equipe" };

export default async function NewMemberPage() {
  const session = await requireManager();
  return (
    <>
      <PageHeader title="Nova pessoa na equipe" />
      <NewMemberForm canOwner={session.role === "owner"} />
    </>
  );
}
