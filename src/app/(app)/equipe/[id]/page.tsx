import { notFound } from "next/navigation";
import { requirePermission } from "@/server/auth";
import { listAccessEvents } from "@/server/access-events";
import { listFunctions } from "@/server/functions";
import { lockedPeople } from "@/server/rate-limit";
import { listTeam } from "@/server/team";
import { ButtonLink, Card, PageHeader } from "@/components/ui";
import { accessLabel, canManageMember, covers, effectivePermissions, differsFromFunction } from "@/lib/permissions";
import { formatDateTime } from "@/lib/format";
import { EditMemberForm, ResetPasswordForm, UnlockForm } from "../member-form";

export const metadata = { title: "Pessoa da equipe" };

export default async function MemberPage({ params }: { params: Promise<{ id: string }> }) {
  const session = await requirePermission("equipe");
  const { id } = await params;
  const member = (await listTeam(session.companyId)).find((m) => m.id === id);
  if (!member) notFound();
  const blocked = canManageMember({ id: session.userId, role: session.role, permissions: session.permissions }, member);
  const [locked, events, functions] = await Promise.all([lockedPeople([member]), listAccessEvents(session.companyId, member.id), listFunctions(session.companyId)]);
  const isSelf = member.id === session.userId;

  return (
    <>
      <PageHeader title={member.name} actions={<ButtonLink href="/equipe" variant="secondary">Voltar</ButtonLink>} />
      <p className="mb-6 text-sm text-slate-500">
        {member.email} · {accessLabel(member)}
        {differsFromFunction(member) && " (acessos diferentes da função)"} · último acesso{" "}
        {member.lastLoginAt ? formatDateTime(member.lastLoginAt) : "nunca"}
      </p>
      {blocked ? (
        <Card className="text-sm text-slate-600">{blocked}</Card>
      ) : (
        <div className="flex flex-col gap-8">
          <UnlockForm id={member.id} minutes={locked.get(member.id) ?? 0} />
          <EditMemberForm
            member={{
              id: member.id,
              name: member.name,
              role: member.role,
              active: member.active,
              functionId: member.functionId,
              label: accessLabel(member),
              permissions: member.role === "owner" ? [] : effectivePermissions(member),
            }}
            functions={functions.filter((f) => f.id === member.functionId || covers(session, f.permissions))}
            allowed={effectivePermissions(session)}
            canOwner={session.role === "owner"}
            isSelf={isSelf}
          />
          {!isSelf && (
            <section>
              <h2 className="mb-1 font-semibold">Esqueceu a senha?</h2>
              <p className="mb-3 text-sm text-slate-500">
                Defina uma senha provisória e passe para a pessoa. Ela é desconectada de todos os aparelhos, desbloqueada
                se for o caso, e cria a própria senha no próximo acesso.
              </p>
              <ResetPasswordForm id={member.id} />
            </section>
          )}
          {events.length > 0 && (
            <section>
              <h2 className="mb-2 font-semibold">Histórico do acesso</h2>
              <ul className="space-y-1 text-sm text-slate-600">
                {events.map((e) => (
                  <li key={e.id}>
                    {formatDateTime(e.createdAt)} · {e.label}
                    {e.actor && ` por ${e.actor}`}
                  </li>
                ))}
              </ul>
            </section>
          )}
        </div>
      )}
    </>
  );
}
