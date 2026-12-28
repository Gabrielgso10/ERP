import { requirePermission } from "@/server/auth";
import { getRecipe, listRecipes } from "@/server/production";
import { PageHeader } from "@/components/ui";
import { can } from "@/lib/permissions";
import { ProductionForm, type RecipeOption } from "./production-form";

export const metadata = { title: "Registrar produção" };

export default async function NewProductionPage({ searchParams }: { searchParams: Promise<{ produto?: string }> }) {
  const session = await requirePermission("producao");
  const costs = can(session, "custos");
  const { produto } = await searchParams;
  const recipes = await listRecipes(session.companyId);
  const options: RecipeOption[] = await Promise.all(
    recipes.map(async (r) => ({
      id: r.id,
      name: r.name,
      unit: r.unit,
      recipeYield: r.recipeYield!,
      items: (await getRecipe(session.companyId, r.id)).map((i) => ({
        ingredientId: i.ingredientId,
        name: i.name,
        unit: i.unit,
        quantity: i.quantity,
        stockQty: i.stockQty,
        // Vai para o navegador: sem a permissão, o custo não sai do servidor.
        costCents: costs ? i.costCents : 0,
      })),
    })),
  );
  const initial = options.some((o) => o.id === produto) ? produto! : (options[0]?.id ?? "");
  return (
    <>
      <PageHeader title="Registrar produção" />
      <p className="mb-4 max-w-3xl text-sm text-slate-600">
        A produção tira do estoque os insumos da ficha técnica e coloca o produto pronto, com o custo dos insumos usados.
      </p>
      <ProductionForm recipes={options} initialProductId={initial} showCost={costs} />
    </>
  );
}
