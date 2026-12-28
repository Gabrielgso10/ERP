import Link from "next/link";
import { notFound } from "next/navigation";
import { and, asc, eq, ne } from "drizzle-orm";
import { db, schema } from "@/db";
import { requireModule } from "@/server/modules";
import { getProduct } from "@/server/products";
import { getRecipe } from "@/server/production";
import { PageHeader } from "@/components/ui";
import { DeleteButton } from "@/components/delete-button";
import { isUuid } from "@/lib/ids";
import { RecipeForm } from "./recipe-form";
import { deleteRecipeAction } from "./actions";

export const metadata = { title: "Ficha técnica" };

export default async function RecipePage({ params }: { params: Promise<{ id: string }> }) {
  const { session } = await requireModule("producao", "ficha_tecnica");
  const { id } = await params;
  const product = isUuid(id) ? await getProduct(session.companyId, id) : null;
  if (!product) notFound();
  const p = schema.products;
  const [items, ingredients] = await Promise.all([
    getRecipe(session.companyId, product.id),
    db
      .select({ id: p.id, name: p.name, unit: p.unit, costCents: p.costCents, sellable: p.sellable })
      .from(p)
      .where(and(eq(p.companyId, session.companyId), eq(p.active, true), ne(p.id, product.id)))
      .orderBy(asc(p.name)),
  ]);

  return (
    <>
      <PageHeader
        title={`Ficha técnica: ${product.name}`}
        actions={
          <>
            {product.recipeYield && <DeleteButton action={deleteRecipeAction.bind(null, product.id)} label="Apagar receita" />}
            {product.recipeYield && (
              <Link href={`/producao/nova?produto=${product.id}`} className="self-center text-sm text-emerald-700 hover:underline">
                Produzir →
              </Link>
            )}
          </>
        }
      />
      <RecipeForm
        product={{ id: product.id, name: product.name, unit: product.unit, priceCents: product.priceCents }}
        ingredients={ingredients}
        initial={{ recipeYield: product.recipeYield, items: items.map((i) => ({ ingredientId: i.ingredientId, quantity: i.quantity })) }}
      />
    </>
  );
}
