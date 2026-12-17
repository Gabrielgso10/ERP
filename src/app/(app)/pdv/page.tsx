import { and, asc, eq } from "drizzle-orm";
import { db, schema } from "@/db";
import { getCurrentCompany, requireSession } from "@/server/auth";
import { getOpenCashRegister } from "@/server/cash";
import { Card, PageHeader } from "@/components/ui";
import { OpenCashForm } from "../caixa/cash-forms";
import { Pos } from "./pos";

export const metadata = { title: "PDV" };

export default async function PosPage() {
  const session = await requireSession();
  const company = await getCurrentCompany();
  const register = await getOpenCashRegister(session.companyId);

  if (!register) {
    return (
      <>
        <PageHeader title="Ponto de venda" />
        <Card className="max-w-xl">
          <h2 className="mb-1 font-semibold">O caixa está fechado</h2>
          <p className="mb-4 text-sm text-slate-500">Abra o caixa para começar a vender.</p>
          <OpenCashForm />
        </Card>
      </>
    );
  }

  const p = schema.products;
  const s = schema.services;
  const c = schema.customers;
  const [products, services, customers] = await Promise.all([
    db
      .select({ id: p.id, name: p.name, unit: p.unit, priceCents: p.priceCents, stockQty: p.stockQty, barcode: p.barcode, sku: p.sku })
      .from(p)
      .where(and(eq(p.companyId, session.companyId), eq(p.active, true)))
      .orderBy(asc(p.name))
      .limit(5000),
    db
      .select({ id: s.id, name: s.name, priceCents: s.priceCents, durationMin: s.durationMin })
      .from(s)
      .where(and(eq(s.companyId, session.companyId), eq(s.active, true)))
      .orderBy(asc(s.name))
      .limit(1000),
    db
      .select({ id: c.id, name: c.name })
      .from(c)
      .where(and(eq(c.companyId, session.companyId), eq(c.active, true)))
      .orderBy(asc(c.name))
      .limit(5000),
  ]);

  return (
    <>
      <PageHeader title="Ponto de venda" />
      <Pos
        products={products.map((x) => ({ ...x, stockQty: Number(x.stockQty) }))}
        services={services}
        customers={customers}
        servicesFirst={company.segment === "salao" || company.segment === "barbearia"}
      />
    </>
  );
}
