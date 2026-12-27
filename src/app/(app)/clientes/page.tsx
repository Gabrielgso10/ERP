import Link from "next/link";
import { getCurrentCompany, requirePermission } from "@/server/auth";
import { countCustomers, listCustomers } from "@/server/customers";
import { customersWithBirthday } from "@/server/customer-history";
import { Badge, ButtonLink, EmptyState, PageHeader, cx } from "@/components/ui";
import { RowLink } from "@/components/row-link";
import { Pagination } from "@/components/pagination";
import { SearchBox } from "@/components/search-box";
import { pageNumber, pageWindow } from "@/lib/pagination";
import { formatDocument, formatPhone, todayISO } from "@/lib/format";
import { formatDayMonth } from "@/lib/finance";
import { birthdayInfo, birthdayLabel, birthdayMessage, upcomingBirthdays, whatsappLink } from "@/lib/customers";
import { companyTerms } from "@/lib/segments";

export const metadata = { title: "Clientes" };

export default async function CustomersPage({ searchParams }: { searchParams: Promise<{ q?: string; ver?: string; pagina?: string }> }) {
  const session = await requirePermission("clientes");
  const company = await getCurrentCompany();
  const t = companyTerms(company);
  const { q, ver, pagina } = await searchParams;
  const today = todayISO();
  const birthdays = ver === "aniversariantes";

  const tabs = (
    <div className="mb-4 flex gap-1 border-b border-slate-200 text-sm">
      {[
        { href: "/clientes", label: "Todos", on: !birthdays },
        { href: "/clientes?ver=aniversariantes", label: "Aniversariantes (30 dias)", on: birthdays },
      ].map((x) => (
        <Link
          key={x.href}
          href={x.href}
          className={cx(
            "tap -mb-px border-b-2 px-4 py-2",
            x.on ? "border-emerald-600 font-medium text-emerald-800" : "border-transparent text-slate-600 hover:text-slate-900",
          )}
        >
          {x.label}
        </Link>
      ))}
    </div>
  );
  const header = <PageHeader title={t.clientes} actions={<ButtonLink href="/clientes/novo">Novo {t.cliente.toLowerCase()}</ButtonLink>} />;

  if (birthdays) {
    const rows = upcomingBirthdays(await customersWithBirthday(session.companyId, today, 30), today, 30);
    const from = company.tradeName ?? company.name;
    return (
      <>
        {header}
        {tabs}
        {rows.length === 0 ? (
          <EmptyState>Ninguém faz aniversário nos próximos 30 dias. Cadastre a data de nascimento para aparecer aqui.</EmptyState>
        ) : (
          <div className="table-card">
            <table className="w-full text-left text-sm">
              <thead className="bg-slate-50 text-slate-600">
                <tr>
                  <th className="px-4 py-2">Nome</th>
                  <th className="px-4 py-2">Aniversário</th>
                  <th className="px-4 py-2">Quando</th>
                  <th className="px-4 py-2">Idade</th>
                  <th className="px-4 py-2">Telefone</th>
                  <th className="px-4 py-2"></th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {rows.map(({ row, info }) => {
                  const wa = whatsappLink(row.phone, birthdayMessage(row.name, from));
                  return (
                    <tr key={row.id} className={cx("hover:bg-slate-50", info.inDays === 0 && "bg-amber-50")}>
                      <td data-main className="px-4 py-2">
                        <RowLink href={`/clientes/${row.id}`} className="font-medium text-emerald-700 hover:underline">
                          {row.name}
                        </RowLink>
                      </td>
                      <td data-label="Aniversário" className="px-4 py-2">{formatDayMonth(row.birthDate!)}</td>
                      <td data-label="Quando" className="px-4 py-2">{birthdayLabel(info)}</td>
                      <td data-label="Idade" className="px-4 py-2">{info.turning} anos</td>
                      <td data-label="Telefone" className="px-4 py-2">{formatPhone(row.phone)}</td>
                      <td className="px-4 py-2 text-right">
                        {wa && (
                          <a href={wa} target="_blank" rel="noopener noreferrer" className="text-emerald-700 hover:underline">
                            Parabéns no WhatsApp
                          </a>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </>
    );
  }

  const page = pageNumber(pagina);
  const [rows, total] = await Promise.all([listCustomers(session.companyId, q, pageWindow(page)), countCustomers(session.companyId, q)]);
  return (
    <>
      {header}
      {tabs}
      <SearchBox q={q} placeholder="Buscar por nome, CPF/CNPJ ou telefone" />
      {rows.length === 0 ? (
        <EmptyState>{q ? `Nenhum ${t.cliente.toLowerCase()} encontrado.` : `Nenhum ${t.cliente.toLowerCase()} cadastrado ainda.`}</EmptyState>
      ) : (
        <>
        <div className="table-card">
          <table className="w-full text-left text-sm">
            <thead className="bg-slate-50 text-slate-600">
              <tr>
                <th className="px-4 py-2">Nome</th>
                <th className="px-4 py-2">CPF/CNPJ</th>
                <th className="px-4 py-2">Telefone</th>
                <th className="px-4 py-2">Aniversário</th>
                <th className="px-4 py-2">Cidade</th>
                <th className="px-4 py-2">Situação</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {rows.map((r) => {
                const b = birthdayInfo(r.birthDate, today);
                return (
                  <tr key={r.id} className="hover:bg-slate-50">
                    <td data-main className="px-4 py-2">
                      <RowLink href={`/clientes/${r.id}`} className="font-medium text-emerald-700 hover:underline">
                        {r.name}
                      </RowLink>
                    </td>
                    <td data-label="CPF/CNPJ" className="px-4 py-2">{formatDocument(r.document)}</td>
                    <td data-label="Telefone" className="px-4 py-2">{formatPhone(r.phone)}</td>
                    <td data-label="Aniversário" className="px-4 py-2">
                      {b ? (
                        <>
                          {formatDayMonth(r.birthDate!)}
                          {b.inDays <= 7 && <span className="ml-1 text-amber-700">🎂 {birthdayLabel(b).toLowerCase()}</span>}
                        </>
                      ) : (
                        ""
                      )}
                    </td>
                    <td data-label="Cidade" className="px-4 py-2">{r.city ? `${r.city}${r.state ? "/" + r.state : ""}` : ""}</td>
                    <td data-label="Situação" className="px-4 py-2">
                      <Badge active={r.active} />
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
        <Pagination basePath="/clientes" params={{ q }} page={page} total={total} />
        </>
      )}
    </>
  );
}
