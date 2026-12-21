import Link from "next/link";
import { requireManager } from "@/server/auth";
import { listTeam } from "@/server/team";
import { ButtonLink, Card, FormMessage, PageHeader, cx } from "@/components/ui";
import { ROLE_DESCRIPTIONS, ROLE_LABELS, ROLES } from "@/lib/permissions";
import { formatDateTime } from "@/lib/format";

export const metadata = { title: "Equipe" };

export default async function TeamPage({ searchParams }: { searchParams: Promise<{ criado?: string }> }) {
  const session = await requireManager();
  const team = await listTeam(session.companyId);
  const { criado } = await searchParams;

  return (
    <>
      <PageHeader title="Equipe e acessos" actions={<ButtonLink href="/equipe/novo">Nova pessoa</ButtonLink>} />
      {criado && (
        <div className="mb-4">
          <FormMessage ok message="Acesso criado. Passe o e-mail e a senha provisória para a pessoa; ela cria a própria senha no primeiro acesso." />
        </div>
      )}
      <div className="overflow-x-auto rounded-lg border border-slate-200 bg-white">
        <table className="w-full text-left text-sm">
          <thead className="bg-slate-50 text-slate-600">
            <tr>
              <th className="px-4 py-2">Nome</th>
              <th className="px-4 py-2">E-mail</th>
              <th className="px-4 py-2">Papel</th>
              <th className="px-4 py-2">Situação</th>
              <th className="px-4 py-2">Último acesso</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {team.map((m) => (
              <tr key={m.id} className="hover:bg-slate-50">
                <td className="px-4 py-2">
                  <Link href={`/equipe/${m.id}`} className="font-medium text-emerald-700 hover:underline">
                    {m.name}
                  </Link>
                  {m.id === session.userId && <span className="ml-2 text-xs text-slate-500">(você)</span>}
                </td>
                <td className="px-4 py-2">{m.email}</td>
                <td className="px-4 py-2">{ROLE_LABELS[m.role]}</td>
                <td className="px-4 py-2">
                  <span
                    className={cx(
                      "rounded-full px-2 py-0.5 text-xs font-medium",
                      !m.active
                        ? "bg-slate-100 text-slate-600"
                        : m.mustChangePassword
                          ? "bg-amber-100 text-amber-800"
                          : "bg-emerald-100 text-emerald-800",
                    )}
                  >
                    {!m.active ? "Desativado" : m.mustChangePassword ? "Aguardando 1º acesso" : "Ativo"}
                  </span>
                </td>
                <td className="px-4 py-2 text-slate-500">{m.lastLoginAt ? formatDateTime(m.lastLoginAt) : "Nunca"}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <Card className="mt-6 text-sm">
        <h2 className="mb-2 font-semibold">O que cada papel pode fazer</h2>
        <ul className="space-y-1 text-slate-600">
          {ROLES.map((r) => (
            <li key={r}>
              <strong className="text-slate-800">{ROLE_LABELS[r]}:</strong> {ROLE_DESCRIPTIONS[r]}
            </li>
          ))}
        </ul>
      </Card>
    </>
  );
}
