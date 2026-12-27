import { and, asc, eq } from "drizzle-orm";
import { db, schema } from "@/db";
import { requirePermission } from "@/server/auth";
import { listCategories } from "@/server/finance";
import { PageHeader } from "@/components/ui";
import { EntryForm } from "../entry-form";

export const metadata = { title: "Nova conta" };

export default async function NewEntryPage({ searchParams }: { searchParams: Promise<{ tipo?: string }> }) {
  const session = await requirePermission("financeiro");
  const type = (await searchParams).tipo === "pagar" ? "pagar" : "receber";
  const c = schema.customers;
  const [categories, customers] = await Promise.all([
    listCategories(session.companyId, type),
    type === "receber"
      ? db
          .select({ id: c.id, name: c.name })
          .from(c)
          .where(and(eq(c.companyId, session.companyId), eq(c.active, true)))
          .orderBy(asc(c.name))
          .limit(5000)
      : Promise.resolve([]),
  ]);
  return (
    <>
      <PageHeader title={type === "pagar" ? "Nova conta a pagar" : "Nova conta a receber"} />
      <EntryForm type={type} categories={categories} customers={customers} />
    </>
  );
}
