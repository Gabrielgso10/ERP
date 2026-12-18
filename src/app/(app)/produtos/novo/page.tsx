import { requireSession } from "@/server/auth";
import { categorySuggestions } from "@/server/setup";
import { PageHeader } from "@/components/ui";
import { ProductForm } from "../product-form";

export const metadata = { title: "Novo produto" };

export default async function NewProductPage() {
  const session = await requireSession();
  const categories = await categorySuggestions(session.companyId, "produto");
  return (
    <>
      <PageHeader title="Novo produto" />
      <ProductForm categories={categories} />
    </>
  );
}
