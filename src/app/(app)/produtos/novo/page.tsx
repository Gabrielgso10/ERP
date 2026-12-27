import { requirePermission } from "@/server/auth";
import { can } from "@/lib/permissions";
import { categorySuggestions } from "@/server/setup";
import { PageHeader } from "@/components/ui";
import { ProductForm } from "../product-form";

export const metadata = { title: "Novo produto" };

export default async function NewProductPage() {
  const session = await requirePermission("produtos");
  const categories = await categorySuggestions(session.companyId, "produto");
  return (
    <>
      <PageHeader title="Novo produto" />
      <ProductForm categories={categories} showCost={can(session, "custos")} canSetStock={can(session, "estoque")} />
    </>
  );
}
