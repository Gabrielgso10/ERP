import { requirePermission } from "@/server/auth";
import { listCategories } from "@/server/finance";
import { PageHeader } from "@/components/ui";
import { EntryForm } from "../entry-form";

export const metadata = { title: "Nova conta" };

export default async function NewEntryPage({ searchParams }: { searchParams: Promise<{ tipo?: string }> }) {
  const session = await requirePermission("financeiro");
  const type = (await searchParams).tipo === "pagar" ? "pagar" : "receber";
  const categories = await listCategories(session.companyId, type);
  return (
    <>
      <PageHeader title={type === "pagar" ? "Nova conta a pagar" : "Nova conta a receber"} />
      <EntryForm type={type} categories={categories} />
    </>
  );
}
