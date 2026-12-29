import Link from "next/link";
import { notFound } from "next/navigation";
import { getCurrentCompany, requirePermission } from "@/server/auth";
import { getRecipe } from "@/server/production";
import { getProduct } from "@/server/products";
import { categorySuggestions } from "@/server/setup";
import { listMovements } from "@/server/stock";
import { Card, PageHeader } from "@/components/ui";
import { DeleteButton } from "@/components/delete-button";
import { can, canSeeAllProducts } from "@/lib/permissions";
import { hasModule } from "@/lib/segments";
import { Qty, UnitTag } from "@/components/quantity";
import { formatDateTime, formatMoney, formatQuantity } from "@/lib/format";
import { formatPct, margin, recipeCost, STOCK_REASON_LABEL } from "@/lib/stock";
import { unitName } from "@/lib/units";
import { isUuid } from "@/lib/ids";
import { ProductForm } from "../product-form";
import { deleteProduct } from "../actions";
import { AdjustStockForm } from "./adjust-form";
import { SignedQty } from "../../estoque/tabs";

export default async function EditProductPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const session = await requirePermission("consulta");
  const company = await getCurrentCompany();
  const product = isUuid(id) ? await getProduct(session.companyId, id, !canSeeAllProducts(session)) : null;
  if (!product) notFound();
  const edit = can(session, "produtos");
  const costs = can(session, "custos");
  const stock = can(session, "estoque");
  const [categories, moves, ingredients] = await Promise.all([
    categorySuggestions(session.companyId, "produto"),
    stock ? listMovements(session.companyId, { productId: product.id }, { limit: 8, offset: 0 }) : Promise.resolve([]),
    costs && product.sellable && product.recipeYield && can(session, "ficha_tecnica") && hasModule(company, "producao")
      ? getRecipe(session.companyId, product.id) : Promise.resolve([]),
  ]);
  const mg = costs && product.sellable ? margin(product.priceCents, product.costCents) : null;

  return (
    <>
      <PageHeader title={product.name} actions={edit && can(session, "excluir") ? <DeleteButton action={deleteProduct.bind(null, product.id)} /> : undefined} />
      <div className="grid gap-6 xl:grid-cols-[1fr_24rem]">
        {edit ? (
          // Sem a permissão de custos, o valor nem é enviado ao navegador.
          <ProductForm product={costs ? product : { ...product, costCents: null }} categories={categories} showCost={costs} />
        ) : (
          <Card className="max-w-xl">
            <dl className="grid grid-cols-2 gap-2 text-sm">
              <dt className="text-slate-500">Preço</dt>
              <dd className="text-right">{formatMoney(product.priceCents)}</dd>
              <dt className="text-slate-500">Unidade</dt>
              <dd className="text-right">{unitName(product.unit)} <UnitTag unit={product.unit} /></dd>
              <dt className="text-slate-500">Categoria</dt>
              <dd className="text-right">{product.category ?? "—"}</dd>
              <dt className="text-slate-500">Em estoque</dt>
              <dd className="text-right"><Qty value={product.stockQty} unit={product.unit} /></dd>
            </dl>
            <p className="mt-4 text-xs text-slate-500">Seu acesso é só de consulta a este cadastro.</p>
          </Card>
        )}
        {(costs || stock) && (
          <div className="space-y-6">
            {mg && (
              <Card>
                <h2 className="mb-2 font-semibold">Custo e margem salvos</h2>
                <dl className="grid grid-cols-2 gap-2 text-sm">
                  <dt className="text-slate-500">Preço</dt>
                  <dd className="text-right">{formatMoney(product.priceCents)}</dd>
                  <dt className="text-slate-500">Custo médio</dt>
                  <dd className="text-right">{formatMoney(product.costCents)}</dd>
                  <dt className="text-slate-500">Lucro por {product.unit}</dt>
                  <dd className={`text-right font-medium ${mg.profitCents < 0 ? "text-red-600" : "text-success-700"}`}>{formatMoney(mg.profitCents)}</dd>
                  <dt className="text-slate-500">Margem</dt>
                  <dd className="text-right">{formatPct(mg.marginPct)}</dd>
                </dl>
                {ingredients.length > 0 && (
                  <p className="mt-3 text-sm text-slate-600">
                    Ficha técnica atual · {formatMoney(recipeCost(ingredients, product.recipeYield).unitCostCents)} por {product.unit}.
                    O lucro salvo usa o custo médio do estoque.
                  </p>
                )}
                {can(session, "ficha_tecnica") && hasModule(company, "producao") && (
                  <Link href={`/produtos/${product.id}/receita`} className="mt-3 inline-block text-sm text-emerald-700 hover:underline">
                    {product.recipeYield ? "Ver ficha técnica (receita) →" : "Cadastrar ficha técnica (receita) →"}
                  </Link>
                )}
              </Card>
            )}
            {stock && (
              <>
                <Card>
                  <h2 className="mb-3 font-semibold">Ajustar estoque</h2>
                  <AdjustStockForm productId={product.id} unit={product.unit} />
                </Card>
                <Card>
                  <h2 className="mb-3 flex items-center justify-between font-semibold">
                    Últimas movimentações
                    <Link href={`/estoque/movimentacoes?produto=${product.id}&periodo=ano`} className="text-sm font-normal text-emerald-700 hover:underline">
                      Ver todas
                    </Link>
                  </h2>
                  {moves.length === 0 ? (
                    <p className="text-sm text-slate-500">Nenhuma movimentação ainda.</p>
                  ) : (
                    <ul className="divide-y divide-slate-100 text-sm">
                      {moves.map((m) => (
                        <li key={m.id} className="flex justify-between gap-2 py-2">
                          <span>
                            {STOCK_REASON_LABEL[m.reason]}
                            <span className="block text-xs text-slate-500">
                              {formatDateTime(m.createdAt)}
                              {m.notes ? ` · ${m.notes}` : ""}
                            </span>
                          </span>
                          <span className="text-right whitespace-nowrap">
                            <SignedQty value={m.quantity} unit={product.unit} />
                            {m.balanceAfter != null && <span className="block text-xs text-slate-500">saldo {formatQuantity(m.balanceAfter)} {product.unit}</span>}
                          </span>
                        </li>
                      ))}
                    </ul>
                  )}
                </Card>
              </>
            )}
          </div>
        )}
      </div>
    </>
  );
}
