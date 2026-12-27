import { requirePermission } from "@/server/auth";
import { PageHeader } from "@/components/ui";
import { effectivePermissions } from "@/lib/permissions";
import { FunctionForm } from "../function-form";

export const metadata = { title: "Nova função" };

export default async function NewFunctionPage() {
  const session = await requirePermission("equipe");
  return (
    <>
      <PageHeader title="Nova função" />
      <FunctionForm allowed={effectivePermissions(session)} />
    </>
  );
}
