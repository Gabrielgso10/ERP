import { notFound, redirect } from "next/navigation";
import { requirePermission } from "@/server/auth";
import { getPurchase } from "@/server/purchases";
import { PageHeader } from "@/components/ui";
import { centsToInput } from "@/lib/format";
import { isUuid } from "@/lib/ids";
import { PurchaseForm } from "../../purchase-form";
import { purchaseFormData } from "../../form-data";

export const metadata = { title: "Editar pedido" };

export default async function EditPurchasePage({ params }: { params: Promise<{ id: string }> }) {
  const session = await requirePermission("compras");
  const { id } = await params;
  if (!isUuid(id)) notFound();
  const data = await getPurchase(session.companyId, id);
  if (!data) notFound();
  if (data.purchase.status !== "aberto" || data.purchase.receivedDate) redirect(`/compras/${id}`);
  const { suppliers, products } = await purchaseFormData(session.companyId);
  const c = data.purchase;
  return (
    <>
      <PageHeader title={`Editar pedido nº ${c.number}`} />
      <PurchaseForm
        purchaseId={id}
        suppliers={suppliers}
        products={products}
        initial={{
          supplierId: c.supplierId ?? "",
          orderDate: c.orderDate,
          expectedDate: c.expectedDate ?? "",
          freight: c.freightCents ? centsToInput(c.freightCents) : "",
          discount: c.discountCents ? centsToInput(c.discountCents) : "",
          notes: c.notes ?? "",
          items: data.items.filter((i) => i.productId).map((i) => ({ id: i.id, totalCents: i.totalCents, productId: i.productId!, quantity: i.quantity, unitCostCents: i.unitCostCents })),
        }}
      />
    </>
  );
}
