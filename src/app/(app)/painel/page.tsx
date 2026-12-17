import Link from "next/link";
import { and, count, eq, sql } from "drizzle-orm";
import { db, schema } from "@/db";
import { getCurrentCompany, requireSession } from "@/server/auth";
import { Card, PageHeader } from "@/components/ui";
import { SEGMENT_TIPS } from "@/lib/config";
import { formatQuantity } from "@/lib/format";

export const metadata = { title: "Painel" };

export default async function DashboardPage() {
  const session = await requireSession();
  const company = await getCurrentCompany();

  const [[c], [p], [s], lowStock] = await Promise.all([
    db.select({ n: count() }).from(schema.customers).where(eq(schema.customers.companyId, company.id)),
    db.select({ n: count() }).from(schema.products).where(eq(schema.products.companyId, company.id)),
    db.select({ n: count() }).from(schema.services).where(eq(schema.services.companyId, company.id)),
    db
      .select({
        id: schema.products.id,
        name: schema.products.name,
        unit: schema.products.unit,
        stockQty: schema.products.stockQty,
        minStock: schema.products.minStock,
      })
      .from(schema.products)
      .where(
        and(
          eq(schema.products.companyId, company.id),
          eq(schema.products.active, true),
          sql`${schema.products.minStock} > 0`,
          sql`${schema.products.stockQty} <= ${schema.products.minStock}`,
        ),
      )
      .orderBy(schema.products.name)
      .limit(10),
  ]);

  const cards = [
    { label: "Clientes", value: c.n, href: "/clientes" },
    { label: "Produtos", value: p.n, href: "/produtos" },
    { label: "Serviços", value: s.n, href: "/servicos" },
  ];

  return (
    <>
      <PageHeader title={`Olá, ${session.name.split(" ")[0]}!`} />
      <p className="mb-6 rounded-md bg-emerald-50 px-4 py-3 text-sm text-emerald-900">{SEGMENT_TIPS[company.segment]}</p>
      <div className="mb-8 grid gap-4 sm:grid-cols-3">
        {cards.map((card) => (
          <Link key={card.href} href={card.href}>
            <Card className="transition hover:border-emerald-400">
              <p className="text-sm text-slate-500">{card.label}</p>
              <p className="text-3xl font-semibold text-slate-900">{card.value}</p>
            </Card>
          </Link>
        ))}
      </div>
      <Card>
        <h2 className="mb-3 font-semibold">Estoque baixo</h2>
        {lowStock.length === 0 ? (
          <p className="text-sm text-slate-500">Nenhum produto abaixo do estoque mínimo.</p>
        ) : (
          <ul className="divide-y divide-slate-100 text-sm">
            {lowStock.map((item) => (
              <li key={item.id} className="flex justify-between py-2">
                <Link href={`/produtos/${item.id}`} className="hover:underline">
                  {item.name}
                </Link>
                <span className="text-red-600">
                  {formatQuantity(item.stockQty)} {item.unit} (mín. {formatQuantity(item.minStock)})
                </span>
              </li>
            ))}
          </ul>
        )}
      </Card>
    </>
  );
}
