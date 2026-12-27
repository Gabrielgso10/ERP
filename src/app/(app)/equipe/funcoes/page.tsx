import { requirePermission } from "@/server/auth";
import { listFunctions } from "@/server/functions";
import { listTeam } from "@/server/team";
import { RowLink } from "@/components/row-link";
import { ButtonLink, EmptyState, PageHeader } from "@/components/ui";
import { differsFromFunction, PERMISSIONS } from "@/lib/permissions";

export const metadata = { title: "Funções" };

export default async function FunctionsPage() {
  const session = await requirePermission("equipe");
  const [functions, team] = await Promise.all([listFunctions(session.companyId), listTeam(session.companyId)]);
  return (
    <>
      <PageHeader
        title="Funções"
        actions={
          <>
            <ButtonLink href="/equipe" variant="secondary">
              Voltar para a equipe
            </ButtonLink>
            <ButtonLink href="/equipe/funcoes/nova">Nova função</ButtonLink>
          </>
        }
      />
      <p className="mb-6 max-w-3xl text-sm text-slate-600">
        Cadastre as funções da sua empresa e o que cada uma acessa. Ao criar um usuário com uma função, os acessos dela já vêm marcados, e você
        ainda pode ajustar os daquela pessoa.
      </p>
      {functions.length === 0 ? (
        <EmptyState>Nenhuma função cadastrada ainda.</EmptyState>
      ) : (
        <div className="table-card">
          <table className="w-full text-left text-sm">
            <thead className="bg-slate-50 text-slate-600">
              <tr>
                <th className="px-4 py-2">Função</th>
                <th className="px-4 py-2">Acessos</th>
                <th className="px-4 py-2">Pessoas</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {functions.map((fn) => {
                const members = team.filter((m) => m.functionId === fn.id);
                const different = members.filter(differsFromFunction).length;
                return (
                  <tr key={fn.id} className="hover:bg-slate-50">
                    <td data-main className="px-4 py-2">
                      <RowLink href={`/equipe/funcoes/${fn.id}`} className="font-medium text-emerald-700 hover:underline">
                        {fn.name}
                      </RowLink>
                    </td>
                    <td data-label="Acessos" className="px-4 py-2 text-slate-600">
                      {PERMISSIONS.filter((p) => fn.permissions.includes(p.key))
                        .map((p) => p.label)
                        .join(", ")}
                    </td>
                    <td data-label="Pessoas" className="px-4 py-2 whitespace-nowrap">
                      {members.length}
                      {different > 0 && <span className="text-slate-500"> ({different} com acessos diferentes)</span>}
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
