import { requirePermission } from "@/server/auth";
import { lowStockProducts } from "@/server/stock";
import { PageHeader } from "@/components/ui";
import { todayISO } from "@/lib/format";
import { suggestedPurchaseQty, toMilli } from "@/lib/stock";
import { isUuid } from "@/lib/ids";
import { PurchaseForm } from "../purchase-form";
import { purchaseFormData } from "../form-data";

export const metadata = { title: "Novo pedido de compra" };

export default async function NewPurchasePage({ searchParams }: { searchParams: Promise<{ sugestao?: string; fornecedor?: string; produto?: string }> }) {
  const session = await requirePermission("compras");
  const sp = await searchParams;
  const { suppliers, products, costs } = await purchaseFormData(session.companyId);
  const productMap = new Map(products.map((p) => [p.id, p]));

  // "Comprar o que está acabando": vem do painel ou da tela de estoque.
  let items: { productId: string; quantity: string; unitCostCents: number }[] = [];
  if (sp.sugestao) {
    const low = await lowStockProducts(session.companyId);
    items = low
      .map((p) => ({ productId: p.id, quantity: suggestedPurchaseQty(p.stockQty, p.minStock, p.unit), unitCostCents: costs.get(p.id) ?? p.costCents }))
      .filter((i) => toMilli(i.quantity) > 0);
  } else if (sp.produto && productMap.has(sp.produto)) {
    const p = productMap.get(sp.produto)!;
    items = [{ productId: p.id, quantity: "1.000", unitCostCents: p.lastCostCents ?? p.costCents }];
  }

  return (
    <>
      <PageHeader title="Novo pedido de compra" />
      {sp.sugestao && (
        <p className="mb-4 rounded-md bg-amber-50 px-4 py-3 text-sm text-amber-900">
          {items.length
            ? `Sugestão com ${items.length} produto(s) no estoque mínimo, na quantidade para chegar ao dobro do mínimo. Ajuste à vontade.`
            : "Nenhum produto está abaixo do estoque mínimo agora."}
        </p>
      )}
      <PurchaseForm
        suppliers={suppliers}
        products={products}
        initial={{
          supplierId: sp.fornecedor && isUuid(sp.fornecedor) && suppliers.some((s) => s.id === sp.fornecedor) ? sp.fornecedor : "",
          orderDate: todayISO(),
          expectedDate: "",
          freight: "",
          discount: "",
          notes: "",
          items,
        }}
      />
    </>
  );
}
