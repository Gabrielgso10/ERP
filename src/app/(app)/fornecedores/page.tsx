import { and, asc, eq, ilike, or, sql } from "drizzle-orm";
import { db, schema } from "@/db";
import { requirePermission } from "@/server/auth";
import { Badge, ButtonLink, EmptyState, PageHeader } from "@/components/ui";
import { RowLink } from "@/components/row-link";
import { Pagination } from "@/components/pagination";
import { SearchBox } from "@/components/search-box";
import { countRows } from "@/server/paging";
import { pageNumber, pageWindow } from "@/lib/pagination";
import { formatMoney, formatPhone } from "@/lib/format";
import { formatDate } from "@/lib/finance";

export const metadata = { title: "Fornecedores" };

export default async function SuppliersPage({ searchParams }: { searchParams: Promise<{ q?: string; pagina?: string }> }) {
  const session = await requirePermission("compras");
  const { q, pagina } = await searchParams;
  const t = schema.suppliers;
  const term = q?.trim();
  const where = and(eq(t.companyId, session.companyId), term ? or(ilike(t.name, `%${term}%`), ilike(t.contactName, `%${term}%`), ilike(t.document, `%${term}%`)) : undefined);
  const page = pageNumber(pagina);
  const { limit, offset } = pageWindow(page);
  const list = db
    .select({
      supplier: t,
      lastPurchase: sql<string | null>`(select max(c.received_date)::text from purchases c where c.supplier_id = ${t.id} and c.status = 'recebido')`,
      totalCents: sql<number>`(select coalesce(sum(c.total_cents), 0)::bigint from purchases c where c.supplier_id = ${t.id} and c.status = 'recebido')`,
    })
    .from(t)
    .where(where)
    .orderBy(asc(t.name), asc(t.id))
    .limit(limit)
    .offset(offset);
  const [rows, total] = await Promise.all([list, countRows(t, where)]);

  return (
    <>
      <PageHeader title="Fornecedores" actions={<ButtonLink href="/fornecedores/novo">Novo fornecedor</ButtonLink>} />
      <SearchBox q={q} placeholder="Buscar por nome, contato ou CNPJ" />
      {rows.length === 0 ? (
        <EmptyState>{q ? "Nenhum fornecedor encontrado." : "Nenhum fornecedor cadastrado ainda."}</EmptyState>
      ) : (
        <>
        <div className="table-card">
          <table className="w-full text-left text-sm">
            <thead className="bg-slate-50 text-slate-600">
              <tr>
                <th className="px-4 py-2">Nome</th>
                <th className="px-4 py-2">Contato</th>
                <th className="px-4 py-2">Telefone</th>
                <th className="px-4 py-2">Última compra</th>
                <th className="px-4 py-2 text-right">Total comprado</th>
                <th className="px-4 py-2">Situação</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {rows.map(({ supplier: s, lastPurchase, totalCents }) => (
                <tr key={s.id} className="hover:bg-slate-50">
                  <td data-main className="px-4 py-2">
                    <RowLink href={`/fornecedores/${s.id}`} className="font-medium text-emerald-700 hover:underline">
                      {s.name}
                    </RowLink>
                  </td>
                  <td data-label="Contato" className="px-4 py-2 text-slate-600">{s.contactName}</td>
                  <td data-label="Telefone" className="px-4 py-2">{formatPhone(s.phone)}</td>
                  <td data-label="Última compra" className="px-4 py-2">{lastPurchase ? formatDate(lastPurchase) : "—"}</td>
                  <td data-label="Total comprado" className="px-4 py-2 text-right">{formatMoney(Number(totalCents))}</td>
                  <td data-label="Situação" className="px-4 py-2">
                    <Badge active={s.active} />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <Pagination basePath="/fornecedores" params={{ q }} page={page} total={total} />
        </>
      )}
    </>
  );
}
