import { requireManager } from "@/server/auth";
import { PageHeader } from "@/components/ui";
import { NewMemberForm } from "../member-form";

export const metadata = { title: "Novo usuário" };

export default async function NewMemberPage() {
  const session = await requireManager();
  return (
    <>
      <PageHeader title="Novo usuário" />
      <NewMemberForm canOwner={session.role === "owner"} />
    </>
  );
}
