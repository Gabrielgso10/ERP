import { notFound } from "next/navigation";
import { requireSession } from "@/server/auth";
import { getProduct } from "@/server/products";
import { categorySuggestions } from "@/server/setup";
import { PageHeader } from "@/components/ui";
import { DeleteButton } from "@/components/delete-button";
import { isUuid } from "@/lib/ids";
import { ProductForm } from "../product-form";
import { deleteProduct } from "../actions";

export default async function EditProductPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const session = await requireSession();
  const product = isUuid(id) ? await getProduct(session.companyId, id) : null;
  if (!product) notFound();
  const categories = await categorySuggestions(session.companyId, "produto");

  return (
    <>
      <PageHeader title={product.name} actions={<DeleteButton action={deleteProduct.bind(null, product.id)} />} />
      <ProductForm product={product} categories={categories} />
    </>
  );
}
