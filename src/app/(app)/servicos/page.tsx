import Link from "next/link";
import { getCurrentCompany, requireSession } from "@/server/auth";
import { companyTerms } from "@/lib/segments";
import { listServices } from "@/server/services";
import { Badge, ButtonLink, EmptyState, PageHeader } from "@/components/ui";
import { SearchBox } from "@/components/search-box";
import { formatMoney } from "@/lib/format";
import { isManager } from "@/lib/permissions";

export const metadata = { title: "Serviços" };

export default async function ServicesPage({ searchParams }: { searchParams: Promise<{ q?: string }> }) {
  const session = await requireSession();
  const t = companyTerms(await getCurrentCompany());
  const { q } = await searchParams;
  const rows = await listServices(session.companyId, q);

  return (
    <>
      <PageHeader title={t.servicos} actions={isManager(session.role) ? <ButtonLink href="/servicos/novo">Novo {t.servico.toLowerCase()}</ButtonLink> : undefined} />
      <SearchBox q={q} placeholder="Buscar por nome ou categoria" />
      {rows.length === 0 ? (
        <EmptyState>{q ? "Nenhum serviço encontrado." : "Nenhum serviço cadastrado ainda."}</EmptyState>
      ) : (
        <div className="overflow-x-auto rounded-lg border border-slate-200 bg-white">
          <table className="w-full text-left text-sm">
            <thead className="bg-slate-50 text-slate-600">
              <tr>
                <th className="px-4 py-2">Nome</th>
                <th className="px-4 py-2">Categoria</th>
                <th className="px-4 py-2 text-right">Preço</th>
                <th className="px-4 py-2 text-right">Duração</th>
                <th className="px-4 py-2">Situação</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {rows.map((r) => (
                <tr key={r.id} className="hover:bg-slate-50">
                  <td className="px-4 py-2">
                    <Link href={`/servicos/${r.id}`} className="font-medium text-emerald-700 hover:underline">
                      {r.name}
                    </Link>
                  </td>
                  <td className="px-4 py-2 text-slate-600">{r.category ?? ""}</td>
                  <td className="px-4 py-2 text-right">{formatMoney(r.priceCents)}</td>
                  <td className="px-4 py-2 text-right">{r.durationMin} min</td>
                  <td className="px-4 py-2">
                    <Badge active={r.active} />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </>
  );
}
