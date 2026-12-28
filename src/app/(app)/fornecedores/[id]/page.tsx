import Link from "next/link";
import { notFound } from "next/navigation";
import { and, eq } from "drizzle-orm";
import { db, schema } from "@/db";
import { requirePermission } from "@/server/auth";
import { listPurchases } from "@/server/purchases";
import { ButtonLink, Card, PageHeader } from "@/components/ui";
import { DeleteButton } from "@/components/delete-button";
import { formatMoney } from "@/lib/format";
import { formatDate } from "@/lib/finance";
import { isUuid } from "@/lib/ids";
import { SupplierForm } from "../supplier-form";
import { deleteSupplier } from "../actions";
import { PurchaseStatusPill } from "../../compras/status";

export default async function EditSupplierPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const session = await requirePermission("compras");
  if (!isUuid(id)) notFound();
  const t = schema.suppliers;
  const [supplier] = await db.select().from(t).where(and(eq(t.companyId, session.companyId), eq(t.id, id)));
  if (!supplier) notFound();
  const purchases = await listPurchases(session.companyId, { supplierId: id }, { limit: 100, offset: 0 });

  return (
    <>
      <PageHeader
        title={supplier.name}
        actions={
          <>
            <ButtonLink href={`/compras/nova?fornecedor=${supplier.id}`}>Novo pedido</ButtonLink>
            <DeleteButton action={deleteSupplier.bind(null, supplier.id)} />
          </>
        }
      />
      <div className="grid gap-6 xl:grid-cols-[1fr_26rem]">
        <SupplierForm supplier={supplier} />
        <Card>
          <h2 className="mb-3 font-semibold">Compras deste fornecedor</h2>
          {purchases.length === 0 ? (
            <p className="text-sm text-slate-500">Nenhuma compra ainda.</p>
          ) : (
            <ul className="divide-y divide-slate-100 text-sm">
              {purchases.slice(0, 20).map((c) => (
                <li key={c.id} className="flex items-center justify-between gap-2 py-2">
                  <Link href={`/compras/${c.id}`} className="text-emerald-700 hover:underline">
                    Nº {c.number} · {formatDate(c.receivedDate ?? c.orderDate)}
                  </Link>
                  <span className="flex items-center gap-2">
                    <PurchaseStatusPill status={c.status} />
                    {formatMoney(c.totalCents)}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </Card>
      </div>
    </>
  );
}
