import { requirePermission } from "@/server/auth";
import { stockPosition } from "@/server/stock";
import { categorySuggestions } from "@/server/setup";
import { PageHeader, Select } from "@/components/ui";
import { StockTabs } from "../tabs";
import { InventoryForm } from "./inventory-form";

export const metadata = { title: "Inventário" };

export default async function InventoryPage({ searchParams }: { searchParams: Promise<{ categoria?: string }> }) {
  const session = await requirePermission("estoque");
  const sp = await searchParams;
  const [rows, categories] = await Promise.all([
    stockPosition(session.companyId, { category: sp.categoria || undefined }),
    categorySuggestions(session.companyId, "produto"),
  ]);
  return (
    <>
      <PageHeader title="Inventário" />
      <StockTabs active="inventario" />
      <p className="mb-4 max-w-3xl text-sm text-slate-600">
        Conte o que tem na prateleira e digite a quantidade. Só os produtos preenchidos mudam: o estoque passa a ser o contado e a diferença
        fica registrada nas movimentações como &quot;Inventário&quot;. Com o leitor, cada código lido soma 1. Dá para contar por categoria, um pedaço de cada vez.
      </p>
      <form className="mb-4 flex items-end gap-2">
        <label className="flex flex-col gap-1 text-sm">
          <span className="text-slate-600">Categoria</span>
          <Select name="categoria" defaultValue={sp.categoria ?? ""}>
            <option value="">Todas</option>
            {categories.map((c) => (
              <option key={c}>{c}</option>
            ))}
          </Select>
        </label>
        <button className="btn-secondary">Mostrar</button>
      </form>
      <InventoryForm key={sp.categoria ?? ""} rows={rows.map((r) => ({ id: r.id, name: r.name, unit: r.unit, category: r.category, sku: r.sku, barcode: r.barcode, stockQty: r.stockQty }))} />
    </>
  );
}
