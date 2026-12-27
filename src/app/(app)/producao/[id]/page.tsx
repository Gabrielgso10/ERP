import Link from "next/link";
import { notFound } from "next/navigation";
import { and, eq } from "drizzle-orm";
import { db, schema } from "@/db";
import { requirePermission } from "@/server/auth";
import { listMovements } from "@/server/stock";
import { Card, PageHeader } from "@/components/ui";
import { DeleteButton } from "@/components/delete-button";
import { can, isManager } from "@/lib/permissions";
import { formatDateTime, formatMoney, formatQuantity } from "@/lib/format";
import { formatPct, margin, STOCK_REASON_LABEL } from "@/lib/stock";
import { isUuid } from "@/lib/ids";
import { SignedQty } from "../../estoque/tabs";
import { cancelProductionAction } from "../actions";

export const metadata = { title: "Produção" };

export default async function ProductionDetailPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ nova?: string }> }) {
  const session = await requirePermission("producao");
  const { id } = await params;
  const { nova } = await searchParams;
  if (!isUuid(id)) notFound();
  const pr = schema.productions;
  const p = schema.products;
  const [row] = await db
    .select({ production: pr, productName: p.name, unit: p.unit, priceCents: p.priceCents, userName: schema.users.name })
    .from(pr)
    .innerJoin(p, eq(p.id, pr.productId))
    .leftJoin(schema.users, eq(schema.users.id, pr.userId))
    .where(and(eq(pr.companyId, session.companyId), eq(pr.id, id)));
  if (!row) notFound();
  const x = row.production;
  const manager = isManager(session.role);
  const costs = can(session, "custos");
  const moves = await listMovements(session.companyId, { productionId: id }, { limit: 200, offset: 0 });
  const mg = margin(row.priceCents, x.unitCostCents);

  return (
    <>
      <PageHeader
        title={`Produção nº ${x.number}: ${row.productName}`}
        actions={
          <>
            {manager && !x.canceledAt && <DeleteButton action={cancelProductionAction.bind(null, x.id)} label="Estornar produção" />}
            <Link href="/producao" className="self-center text-sm text-slate-600 hover:underline">
              ← Produção
            </Link>
          </>
        }
      />
      {nova && (
        <p role="status" className="mb-4 rounded-md bg-success-50 px-4 py-3 text-sm text-success-800">
          Produção registrada: {formatQuantity(x.quantity)} {row.unit} de {row.productName} entraram no estoque.
        </p>
      )}
      {x.canceledAt && <p className="mb-4 rounded-md bg-red-50 px-4 py-3 text-sm text-red-700">Produção estornada em {formatDateTime(x.canceledAt)}.</p>}
      <div className="grid gap-6 lg:grid-cols-[1fr_22rem]">
        <Card>
          <h2 className="mb-3 font-semibold">Movimentações de estoque</h2>
          <ul className="divide-y divide-slate-100 text-sm">
            {moves.map((m) => (
              <li key={m.id} className="flex justify-between gap-2 py-2">
                <span>
                  {m.productName}
                  <span className="block text-xs text-slate-500">{STOCK_REASON_LABEL[m.reason]}</span>
                </span>
                <span className="text-right">
                  <SignedQty value={m.quantity} unit={m.unit} />
                  {costs && m.unitCostCents != null && <span className="block text-xs text-slate-500">{formatMoney(m.unitCostCents)}/{m.unit}</span>}
                </span>
              </li>
            ))}
          </ul>
        </Card>
        <Card className="h-fit">
          <dl className="grid grid-cols-2 gap-2 text-sm">
            <dt className="text-slate-500">Quando</dt>
            <dd className="text-right">{formatDateTime(x.createdAt)}</dd>
            <dt className="text-slate-500">Quem</dt>
            <dd className="text-right">{row.userName ?? "—"}</dd>
            <dt className="text-slate-500">Receitas</dt>
            <dd className="text-right">{formatQuantity(x.batches)}</dd>
            <dt className="text-slate-500">Produzido</dt>
            <dd className="text-right">
              {formatQuantity(x.quantity)} {row.unit}
            </dd>
            {costs && (
              <>
                <dt className="text-slate-500">Custo dos insumos</dt>
                <dd className="text-right">{formatMoney(x.totalCostCents)}</dd>
                <dt className="text-slate-500">Custo por {row.unit}</dt>
                <dd className="text-right font-medium">{formatMoney(x.unitCostCents)}</dd>
                <dt className="text-slate-500">Margem no preço atual</dt>
                <dd className="text-right">{formatPct(mg.marginPct)}</dd>
              </>
            )}
          </dl>
          {x.notes && <p className="mt-3 text-sm text-slate-600">{x.notes}</p>}
        </Card>
      </div>
    </>
  );
}
