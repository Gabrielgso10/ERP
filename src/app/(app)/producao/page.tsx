import Link from "next/link";
import { requireSession } from "@/server/auth";
import { listProductions, listRecipes } from "@/server/production";
import { ButtonLink, Card, EmptyState, PageHeader } from "@/components/ui";
import { canSeeFinance } from "@/lib/config";
import { formatDateTime, formatMoney, formatQuantity } from "@/lib/format";
import { formatPct, margin } from "@/lib/stock";

export const metadata = { title: "Produção" };

export default async function ProductionPage() {
  const session = await requireSession();
  const manager = canSeeFinance(session.role);
  const [recipes, productions] = await Promise.all([listRecipes(session.companyId), listProductions(session.companyId, 30)]);

  return (
    <>
      <PageHeader title="Produção" actions={recipes.length > 0 && <ButtonLink href="/producao/nova">Registrar produção</ButtonLink>} />
      <h2 className="mb-2 text-sm font-semibold tracking-wide text-slate-500 uppercase">Fichas técnicas</h2>
      {recipes.length === 0 ? (
        <EmptyState>
          Nenhum produto com ficha técnica ainda.{" "}
          {manager && (
            <>
              Abra um produto em{" "}
              <Link href="/produtos" className="text-emerald-700 underline">
                Produtos
              </Link>{" "}
              e clique em &quot;Cadastrar ficha técnica&quot;.
            </>
          )}
        </EmptyState>
      ) : (
        <div className="mb-8 overflow-x-auto rounded-lg border border-slate-200 bg-white">
          <table className="w-full text-left text-sm">
            <thead className="bg-slate-50 text-slate-600">
              <tr>
                <th className="px-4 py-2">Produto</th>
                <th className="px-4 py-2 text-right">Rende por receita</th>
                <th className="px-4 py-2 text-right">Em estoque</th>
                {manager && (
                  <>
                    <th className="px-4 py-2 text-right">Custo pela receita</th>
                    <th className="px-4 py-2 text-right">Preço</th>
                    <th className="px-4 py-2 text-right">Margem</th>
                  </>
                )}
                <th className="px-4 py-2" />
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {recipes.map((r) => {
                const mg = margin(r.priceCents, r.unitCostCents);
                return (
                  <tr key={r.id} className="hover:bg-slate-50">
                    <td className="px-4 py-2">
                      {manager ? (
                        <Link href={`/produtos/${r.id}/receita`} className="font-medium text-emerald-700 hover:underline">
                          {r.name}
                        </Link>
                      ) : (
                        r.name
                      )}
                      <span className="block text-xs text-slate-500">{r.ingredients} insumo(s)</span>
                    </td>
                    <td className="px-4 py-2 text-right">
                      {formatQuantity(r.recipeYield!)} {r.unit}
                    </td>
                    <td className="px-4 py-2 text-right">
                      {formatQuantity(r.stockQty)} {r.unit}
                    </td>
                    {manager && (
                      <>
                        <td className="px-4 py-2 text-right">
                          {formatMoney(r.unitCostCents)}/{r.unit}
                        </td>
                        <td className="px-4 py-2 text-right">{formatMoney(r.priceCents)}</td>
                        <td className={`px-4 py-2 text-right ${mg.profitCents < 0 ? "text-red-600" : ""}`}>{formatPct(mg.marginPct)}</td>
                      </>
                    )}
                    <td className="px-4 py-2 text-right">
                      <Link href={`/producao/nova?produto=${r.id}`} className="text-emerald-700 hover:underline">
                        Produzir
                      </Link>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}

      <h2 className="mb-2 text-sm font-semibold tracking-wide text-slate-500 uppercase">Últimas produções</h2>
      {productions.length === 0 ? (
        <Card>
          <p className="text-sm text-slate-500">Nenhuma produção registrada.</p>
        </Card>
      ) : (
        <div className="overflow-x-auto rounded-lg border border-slate-200 bg-white">
          <table className="w-full text-left text-sm">
            <thead className="bg-slate-50 text-slate-600">
              <tr>
                <th className="px-4 py-2">Nº</th>
                <th className="px-4 py-2">Quando</th>
                <th className="px-4 py-2">Produto</th>
                <th className="px-4 py-2 text-right">Receitas</th>
                <th className="px-4 py-2 text-right">Produzido</th>
                {manager && <th className="px-4 py-2 text-right">Custo total</th>}
                <th className="px-4 py-2">Quem</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {productions.map((p) => (
                <tr key={p.id} className={p.canceledAt ? "text-slate-400 line-through" : "hover:bg-slate-50"}>
                  <td className="px-4 py-2">
                    <Link href={`/producao/${p.id}`} className="font-medium text-emerald-700 hover:underline">
                      {p.number}
                    </Link>
                  </td>
                  <td className="px-4 py-2 whitespace-nowrap">{formatDateTime(p.createdAt)}</td>
                  <td className="px-4 py-2">{p.productName}</td>
                  <td className="px-4 py-2 text-right">{formatQuantity(p.batches)}</td>
                  <td className="px-4 py-2 text-right">
                    {formatQuantity(p.quantity)} {p.unit}
                  </td>
                  {manager && <td className="px-4 py-2 text-right">{formatMoney(p.totalCostCents)}</td>}
                  <td className="px-4 py-2 text-slate-600">{p.userName}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </>
  );
}
