import Link from "next/link";
import { requireManager } from "@/server/auth";
import { lockedPeople } from "@/server/rate-limit";
import { listTeam } from "@/server/team";
import { ButtonLink, Card, FormMessage, PageHeader, cx } from "@/components/ui";
import { RowLink } from "@/components/row-link";
import { accessLabel, PROFILES } from "@/lib/permissions";
import { formatDateTime } from "@/lib/format";

export const metadata = { title: "Equipe" };

export default async function TeamPage({ searchParams }: { searchParams: Promise<{ criado?: string }> }) {
  const session = await requireManager();
  const team = await listTeam(session.companyId);
  const locked = await lockedPeople(team);
  const needsCode = session.role === "owner" && !team.find((m) => m.id === session.userId)?.hasRecoveryCode;
  const { criado } = await searchParams;

  return (
    <>
      <PageHeader title="Equipe e acessos" actions={<ButtonLink href="/equipe/novo">Novo usuário</ButtonLink>} />
      {criado && (
        <div className="mb-4">
          <FormMessage ok message="Acesso criado. Passe o e-mail e a senha provisória para a pessoa; ela cria a própria senha no primeiro acesso." />
        </div>
      )}
      {needsCode && (
        <p className="mb-4 rounded-md bg-amber-50 px-4 py-3 text-sm text-amber-900">
          Você ainda não tem um código de recuperação. Sem ele, se esquecer a senha, só outro dono pode restaurar.{" "}
          <Link href="/conta#recuperacao" className="font-medium underline">
            Gere o seu código
          </Link>{" "}
          e guarde em lugar seguro.
        </p>
      )}
      <div className="table-card">
        <table className="w-full text-left text-sm">
          <thead className="bg-slate-50 text-slate-600">
            <tr>
              <th className="px-4 py-2">Nome</th>
              <th className="px-4 py-2">E-mail</th>
              <th className="px-4 py-2">Tipo de acesso</th>
              <th className="px-4 py-2">Situação</th>
              <th className="px-4 py-2">Último acesso</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {team.map((m) => (
              <tr key={m.id} className="hover:bg-slate-50">
                <td data-main className="px-4 py-2">
                  <RowLink href={`/equipe/${m.id}`} className="font-medium text-emerald-700 hover:underline">
                    {m.name}
                  </RowLink>
                  {m.id === session.userId && <span className="ml-2 text-xs text-slate-500">(você)</span>}
                </td>
                <td data-label="E-mail" className="px-4 py-2">{m.email}</td>
                <td data-label="Tipo de acesso" className="px-4 py-2">{accessLabel(m)}</td>
                <td data-label="Situação" className="px-4 py-2">
                  <span
                    className={cx(
                      "rounded-full px-2 py-0.5 text-xs font-medium",
                      !m.active
                        ? "bg-slate-100 text-slate-600"
                        : locked.has(m.id)
                          ? "bg-red-100 text-red-700"
                        : m.mustChangePassword
                          ? "bg-amber-100 text-amber-800"
                          : "bg-success-100 text-success-800",
                    )}
                  >
                    {!m.active ? "Desativado" : locked.has(m.id) ? "Bloqueado" : m.mustChangePassword ? "Aguardando 1º acesso" : "Ativo"}
                  </span>
                </td>
                <td data-label="Último acesso" className="px-4 py-2 text-slate-500">{m.lastLoginAt ? formatDateTime(m.lastLoginAt) : "Nunca"}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <Card className="mt-6 text-sm">
        <h2 className="mb-2 font-semibold">Tipos de acesso</h2>
        <ul className="space-y-1 text-slate-600">
          <li>
            <strong className="text-slate-800">Administrador:</strong> acesso a tudo e cria os outros usuários.
          </li>
          <li>
            <strong className="text-slate-800">Gerente:</strong> acesso a tudo, menos mexer em donos.
          </li>
          {PROFILES.map((p) => (
            <li key={p.key}>
              <strong className="text-slate-800">{p.label}:</strong> {p.description}
            </li>
          ))}
        </ul>
        <p className="mt-3 text-slate-600">Abra uma pessoa para marcar ou desmarcar o que ela pode acessar. A mudança vale na hora.</p>
      </Card>
    </>
  );
}
