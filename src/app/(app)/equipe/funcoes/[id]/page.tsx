import { notFound } from "next/navigation";
import { requirePermission } from "@/server/auth";
import { listFunctions } from "@/server/functions";
import { listTeam } from "@/server/team";
import { DeleteButton } from "@/components/delete-button";
import { ButtonLink, Card, PageHeader } from "@/components/ui";
import { canManageFunction, canManageMember, effectivePermissions, differsFromFunction } from "@/lib/permissions";
import { deleteFunction } from "../../actions";
import { FunctionForm } from "../function-form";

export const metadata = { title: "Função" };

export default async function FunctionPage({ params }: { params: Promise<{ id: string }> }) {
  const session = await requirePermission("equipe");
  const { id } = await params;
  const [functions, team] = await Promise.all([listFunctions(session.companyId), listTeam(session.companyId)]);
  const actor = { id: session.userId, role: session.role, permissions: session.permissions };
  const fn = functions.find((f) => f.id === id);
  if (!fn) notFound();
  const members = team.filter((m) => m.functionId === fn.id);
  // Tanto faz se a pessoa foi ajustada ou se a função mudou depois: a tela mostra a diferença e deixa igualar.
  const different = members
    .filter(differsFromFunction)
    .map((m) => ({ id: m.id, name: m.name, permissions: effectivePermissions(m), blocked: canManageMember(actor, m) !== null }));
  const blocked = canManageFunction(session, fn);
  const consequence = members.length
    ? `${members.length === 1 ? "A pessoa" : `As ${members.length} pessoas`} desta função ${members.length === 1 ? "continua" : "continuam"} com os mesmos acessos, mas sem função.`
    : "Ninguém está nesta função.";

  return (
    <>
      <PageHeader
        title={fn.name}
        actions={
          blocked ? (
            <ButtonLink href="/equipe/funcoes" variant="secondary">
              Voltar
            </ButtonLink>
          ) : (
            <DeleteButton action={deleteFunction.bind(null, fn.id)} label="Excluir função" message={`Excluir a função ${fn.name}? ${consequence}`} />
          )
        }
      />
      {blocked ? (
        <Card className="text-sm text-slate-600">{blocked}</Card>
      ) : (
        <FunctionForm fn={fn} allowed={effectivePermissions(session)} following={members.length - different.length} different={different} />
      )}
    </>
  );
}
