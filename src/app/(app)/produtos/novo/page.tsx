import { PageHeader } from "@/components/ui";
import { ProductForm } from "../product-form";

export const metadata = { title: "Novo produto" };

export default function NewProductPage() {
  return (
    <>
      <PageHeader title="Novo produto" />
      <ProductForm />
    </>
  );
}
