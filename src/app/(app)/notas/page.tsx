import Link from "next/link";
import { and, desc, eq, gte, lt, sql } from "drizzle-orm";
import { db, schema } from "@/db";
import { requirePermission } from "@/server/auth";
import { can } from "@/lib/permissions";
import { getFiscalSettings } from "@/server/fiscal/settings";
import { ButtonLink, EmptyState, PageHeader, cx } from "@/components/ui";
import { RowLink } from "@/components/row-link";
import { Pagination } from "@/components/pagination";
import { PeriodFilter } from "@/components/period-filter";
import { dayRange, formatDateTime, formatMoney } from "@/lib/format";
import { pageNumber, pageWindow } from "@/lib/pagination";
import { resolvePeriod } from "@/lib/finance";
import { FISCAL_ENV_LABELS, FISCAL_ENV_SHORT, FISCAL_STATUS_LABELS } from "@/lib/fiscal/venda";
import { FALTA_PROTOCOLO, faltaProtocolo } from "@/lib/fiscal/xml-autorizado";
import { TransmitPending } from "./transmit-pending";

export const metadata = { title: "Notas fiscais" };

export default async function FiscalDocumentsPage({
  searchParams,
}: {
  searchParams: Promise<{ periodo?: string; de?: string; ate?: string; pagina?: string }>;
}) {
  const session = await requirePermission("notas");
  const sp = await searchParams;
  const { from: fromIso, to: toIso, preset } = resolvePeriod(sp, "mes");
  const from = dayRange(fromIso)!.from;
  const to = dayRange(toIso)!.to;
  const d = schema.fiscalDocuments;
  const page = pageNumber(sp.pagina);
  const { limit, offset } = pageWindow(page);

  const [settings, rows] = await Promise.all([
    getFiscalSettings(session.companyId),
    db
      .select({ doc: d, saleNumber: schema.sales.number })
      .from(d)
      .innerJoin(schema.sales, eq(schema.sales.id, d.saleId))
      .where(and(eq(d.companyId, session.companyId), gte(d.createdAt, from), lt(d.createdAt, to)))
      .orderBy(desc(d.createdAt), desc(d.id))
      .limit(limit)
      .offset(offset),
  ]);
  // Contingência pendente aparece sempre, qualquer que seja o período filtrado.
  const [pendingCont] = await db
    .select({ n: sql<number>`count(*)::int`, oldest: sql<Date | null>`min(${d.createdAt})` })
    .from(d)
    .where(and(eq(d.companyId, session.companyId), eq(d.status, "contingencia")));
  // Envios sem resposta conclusiva: sempre aparecem até alguém conferir na SEFAZ.
  const toCheck = await db
    .select({ id: d.id, number: d.number, series: d.series, saleId: d.saleId, saleNumber: schema.sales.number })
    .from(d)
    .innerJoin(schema.sales, eq(schema.sales.id, d.saleId))
    .where(and(eq(d.companyId, session.companyId), eq(d.needsCheck, true)))
    .orderBy(d.createdAt)
    .limit(50);
  const [totals] = await db
    .select({
      authorized: sql<number>`coalesce(sum(${d.totalCents}) filter (where ${d.status} = 'autorizado' and ${d.environment} = 'producao'), 0)::int`,
      rows: sql<number>`count(*)::int`,
      count: sql<number>`count(*) filter (where ${d.status} = 'autorizado' and ${d.environment} = 'producao')::int`,
    })
    .from(d)
    .where(and(eq(d.companyId, session.companyId), gte(d.createdAt, from), lt(d.createdAt, to)));

  return (
    <>
      <PageHeader
        title="Notas fiscais"
        actions={
          can(session, "configuracoes") && (
            <ButtonLink href="/configuracoes/fiscal" variant="secondary">
              Configurar
            </ButtonLink>
          )
        }
      />
      <p className="mb-4 text-sm text-slate-500">
        Ambiente: <strong>{FISCAL_ENV_LABELS[settings?.environment ?? "simulacao"]}</strong>. Notas autorizadas em
        produção no período: <strong>{totals.count}</strong>, somando <strong>{formatMoney(totals.authorized)}</strong>.
        Guarde os XMLs por 5 anos (eles ficam salvos aqui e no backup do banco).
      </p>
      {pendingCont.n > 0 && pendingCont.oldest && <TransmitPending count={pendingCont.n} oldest={formatDateTime(new Date(pendingCont.oldest))} />}
      {toCheck.length > 0 && (
        <div role="alert" className="mb-4 rounded-md border border-red-300 bg-red-50 px-4 py-3 text-sm text-red-900">
          <strong>{toCheck.length} nota(s) a conferir na SEFAZ.</strong> O envio ficou sem resposta e a nota pode ter sido
          autorizada. Abra a venda, consulte a chave na consulta pública e registre o resultado:{" "}
          {toCheck.map((t, i) => (
            <span key={t.id}>
              {i > 0 && ", "}
              <Link href={`/vendas/${t.saleId}`} className="font-medium underline">
                NFC-e nº {t.number} (venda nº {t.saleNumber})
              </Link>
            </span>
          ))}
          .
        </div>
      )}
      <PeriodFilter basePath="/notas" from={fromIso} to={toIso} preset={preset} />
      {rows.length === 0 ? (
        <EmptyState>Nenhuma nota no período. As notas são emitidas pela tela de cada venda ou sozinhas no PDV.</EmptyState>
      ) : (
        <>
        <div className="mt-4 table-card">
          <table className="w-full text-left text-sm">
            <thead className="bg-slate-50 text-slate-600">
              <tr>
                <th className="px-4 py-2">Data</th>
                <th className="px-4 py-2">Nota</th>
                <th className="px-4 py-2">Venda</th>
                <th className="px-4 py-2">Situação</th>
                <th className="px-4 py-2 text-right">Valor</th>
                <th className="px-4 py-2"></th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {rows.map(({ doc, saleNumber }) => (
                <tr key={doc.id} className="hover:bg-slate-50">
                  <td data-main className="px-4 py-2 whitespace-nowrap">{formatDateTime(doc.createdAt)}</td>
                  <td data-label="Nota" className="px-4 py-2 whitespace-nowrap">
                    {doc.kind === "nfce" ? "NFC-e" : "NFS-e"} {doc.series}/{doc.number}
                    {doc.environment !== "producao" && <span className="ml-1 text-xs text-slate-500">({FISCAL_ENV_SHORT[doc.environment]})</span>}
                  </td>
                  <td data-label="Venda" className="px-4 py-2">
                    <RowLink href={`/vendas/${doc.saleId}`} className="text-emerald-700 hover:underline">
                      nº {saleNumber}
                    </RowLink>
                  </td>
                  <td data-label="Situação" className="px-4 py-2">
                    <span
                      className={cx(
                        "rounded-full px-2 py-0.5 text-xs font-medium",
                        doc.status === "autorizado"
                          ? "bg-success-100 text-success-800"
                          : doc.status === "rejeitado" || doc.status === "erro"
                            ? "bg-red-100 text-red-700"
                            : doc.status === "contingencia"
                              ? "bg-amber-100 text-amber-800"
                              : "bg-slate-100 text-slate-700",
                      )}
                      title={doc.message ?? undefined}
                    >
                      {doc.needsCheck ? "A conferir" : FISCAL_STATUS_LABELS[doc.status]}
                    </span>
                    {faltaProtocolo(doc) && <span className="ml-1 text-xs text-amber-800" title={FALTA_PROTOCOLO}>XML sem protocolo</span>}
                  </td>
                  <td data-label="Valor" className="px-4 py-2 text-right">{formatMoney(doc.totalCents)}</td>
                  <td className="px-4 py-2 text-right">
                    <RowLink href={`/notas/${doc.id}/xml`} className="text-xs text-emerald-700 hover:underline">
                      Baixar
                    </RowLink>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <Pagination basePath="/notas" params={preset ? { periodo: preset } : { de: fromIso, ate: toIso }} page={page} total={totals.rows} />
        </>
      )}
    </>
  );
}
