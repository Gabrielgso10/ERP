import Link from "next/link";
import { requirePermission } from "@/server/auth";
import { lockedPeople } from "@/server/rate-limit";
import { listTeam } from "@/server/team";
import { ButtonLink, FormMessage, PageHeader, cx } from "@/components/ui";
import { RowLink } from "@/components/row-link";
import { accessLabel, differsFromFunction } from "@/lib/permissions";
import { formatDateTime } from "@/lib/format";

export const metadata = { title: "Equipe" };

export default async function TeamPage({ searchParams }: { searchParams: Promise<{ criado?: string }> }) {
  const session = await requirePermission("equipe");
  const team = await listTeam(session.companyId);
  const locked = await lockedPeople(team);
  const needsCode = session.role === "owner" && !team.find((m) => m.id === session.userId)?.hasRecoveryCode;
  const { criado } = await searchParams;

  return (
    <>
      <PageHeader title="Equipe e acessos" actions={
          <>
            <ButtonLink href="/equipe/funcoes" variant="secondary">
              Funções
            </ButtonLink>
            <ButtonLink href="/equipe/novo">Novo usuário</ButtonLink>
          </>
        } />
      {criado && (
        <div className="mb-4">
          <FormMessage ok message="Acesso criado. Passe o e-mail e a senha provisória para a pessoa; ela cria a própria senha no primeiro acesso." />
        </div>
      )}
      {needsCode && (
        <p className="mb-4 rounded-md bg-amber-50 px-4 py-3 text-sm text-amber-900">
          Você ainda não tem um código de recuperação. Sem ele, se esquecer a senha, só outro administrador pode restaurar.{" "}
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
              <th className="px-4 py-2">Função</th>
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
                <td data-label="Função" className="px-4 py-2">{accessLabel(m)}{differsFromFunction(m) && <span className="text-slate-500"> (acessos diferentes)</span>}</td>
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
      <p className="mt-6 max-w-3xl text-sm text-slate-600">
        O administrador acessa tudo. As outras pessoas acessam só o que estiver marcado: a função preenche os acessos e você pode ajustar os de cada
        uma. A mudança vale no próximo clique da pessoa.
      </p>
    </>
  );
}
