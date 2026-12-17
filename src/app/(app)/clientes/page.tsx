import Link from "next/link";
import { requireSession } from "@/server/auth";
import { listCustomers } from "@/server/customers";
import { Badge, ButtonLink, EmptyState, PageHeader } from "@/components/ui";
import { SearchBox } from "@/components/search-box";
import { formatDocument, formatPhone } from "@/lib/format";

export const metadata = { title: "Clientes" };

export default async function CustomersPage({ searchParams }: { searchParams: Promise<{ q?: string }> }) {
  const session = await requireSession();
  const { q } = await searchParams;
  const rows = await listCustomers(session.companyId, q);

  return (
    <>
      <PageHeader title="Clientes" actions={<ButtonLink href="/clientes/novo">Novo cliente</ButtonLink>} />
      <SearchBox q={q} placeholder="Buscar por nome, CPF/CNPJ ou telefone" />
      {rows.length === 0 ? (
        <EmptyState>{q ? "Nenhum cliente encontrado." : "Nenhum cliente cadastrado ainda."}</EmptyState>
      ) : (
        <div className="overflow-x-auto rounded-lg border border-slate-200 bg-white">
          <table className="w-full text-left text-sm">
            <thead className="bg-slate-50 text-slate-600">
              <tr>
                <th className="px-4 py-2">Nome</th>
                <th className="px-4 py-2">CPF/CNPJ</th>
                <th className="px-4 py-2">Telefone</th>
                <th className="px-4 py-2">Cidade</th>
                <th className="px-4 py-2">Situação</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {rows.map((r) => (
                <tr key={r.id} className="hover:bg-slate-50">
                  <td className="px-4 py-2">
                    <Link href={`/clientes/${r.id}`} className="font-medium text-emerald-700 hover:underline">
                      {r.name}
                    </Link>
                  </td>
                  <td className="px-4 py-2">{formatDocument(r.document)}</td>
                  <td className="px-4 py-2">{formatPhone(r.phone)}</td>
                  <td className="px-4 py-2">{r.city ? `${r.city}${r.state ? "/" + r.state : ""}` : ""}</td>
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
