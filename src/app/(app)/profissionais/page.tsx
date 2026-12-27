import { requireAgenda } from "@/server/agenda-guard";
import { companyTerms } from "@/lib/segments";
import { getProfessional, listProfessionals } from "@/server/agenda";
import { Badge, ButtonLink, EmptyState, PageHeader } from "@/components/ui";
import { RowLink } from "@/components/row-link";
import { formatPhone } from "@/lib/format";
import { WEEKDAYS_SHORT, formatTime } from "@/lib/agenda";

export const metadata = { title: "Profissionais" };

export default async function ProfessionalsPage() {
  const { session, company } = await requireAgenda();
  const t = companyTerms(company);
  const list = await listProfessionals(session.companyId);
  const rows = await Promise.all(list.map((p) => getProfessional(session.companyId, p.id)));

  return (
    <>
      <PageHeader title={t.profissionais} actions={<ButtonLink href="/profissionais/novo">Novo {t.profissional.toLowerCase()}</ButtonLink>} />
      {rows.length === 0 ? (
        <EmptyState>Nenhum profissional cadastrado ainda. Cadastre quem atende para usar a agenda.</EmptyState>
      ) : (
        <div className="table-card">
          <table className="w-full text-left text-sm">
            <thead className="bg-slate-50 text-slate-600">
              <tr>
                <th className="px-4 py-2">Nome</th>
                <th className="px-4 py-2">Telefone</th>
                <th className="px-4 py-2">Expediente</th>
                <th className="px-4 py-2">Situação</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {rows.map((p) =>
                p ? (
                  <tr key={p.id} className="hover:bg-slate-50">
                    <td data-main className="px-4 py-2">
                      <span className="mr-2 inline-block h-3 w-3 rounded-full align-middle" style={{ backgroundColor: p.color }} />
                      <RowLink href={`/profissionais/${p.id}`} className="font-medium text-emerald-700 hover:underline">
                        {p.name}
                      </RowLink>
                    </td>
                    <td data-label="Telefone" className="px-4 py-2">{formatPhone(p.phone)}</td>
                    <td data-label="Expediente" className="px-4 py-2 text-slate-600">{summarizeHours(p.hours)}</td>
                    <td data-label="Situação" className="px-4 py-2">
                      <Badge active={p.active} />
                    </td>
                  </tr>
                ) : null,
              )}
            </tbody>
          </table>
        </div>
      )}
    </>
  );
}

function summarizeHours(hours: { weekday: number; startMin: number; endMin: number }[]) {
  if (hours.length === 0) return "Sem expediente";
  const days = [...new Set(hours.map((h) => h.weekday))];
  const start = Math.min(...hours.map((h) => h.startMin));
  const end = Math.max(...hours.map((h) => h.endMin));
  return `${days.map((d) => WEEKDAYS_SHORT[d]).join(", ")} · ${formatTime(start)}-${formatTime(end)}`;
}
