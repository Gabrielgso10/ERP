import { notFound } from "next/navigation";
import { requireManager } from "@/server/auth";
import { listTeam } from "@/server/team";
import { ButtonLink, Card, PageHeader } from "@/components/ui";
import { accessLabel, canManageMember, staffPermissions } from "@/lib/permissions";
import { formatDateTime } from "@/lib/format";
import { EditMemberForm, ResetPasswordForm } from "../member-form";

export const metadata = { title: "Pessoa da equipe" };

export default async function MemberPage({ params }: { params: Promise<{ id: string }> }) {
  const session = await requireManager();
  const { id } = await params;
  const member = (await listTeam(session.companyId)).find((m) => m.id === id);
  if (!member) notFound();
  const blocked = canManageMember({ id: session.userId, role: session.role }, member);
  const isSelf = member.id === session.userId;

  return (
    <>
      <PageHeader title={member.name} actions={<ButtonLink href="/equipe" variant="secondary">Voltar</ButtonLink>} />
      <p className="mb-6 text-sm text-slate-500">
        {member.email} · {accessLabel(member)} · último acesso{" "}
        {member.lastLoginAt ? formatDateTime(member.lastLoginAt) : "nunca"}
      </p>
      {blocked ? (
        <Card className="text-sm text-slate-600">{blocked}</Card>
      ) : (
        <div className="flex flex-col gap-8">
          <EditMemberForm
            member={{
              id: member.id,
              name: member.name,
              role: member.role,
              active: member.active,
              permissions: member.role === "staff" ? staffPermissions(member.permissions) : [],
            }}
            canOwner={session.role === "owner"} isSelf={isSelf} />
          {!isSelf && (
            <section>
              <h2 className="mb-1 font-semibold">Esqueceu a senha?</h2>
              <p className="mb-3 text-sm text-slate-500">
                Defina uma senha provisória e passe para a pessoa. Ela é desconectada de todos os aparelhos e cria a
                própria senha no próximo acesso.
              </p>
              <ResetPasswordForm id={member.id} />
            </section>
          )}
        </div>
      )}
    </>
  );
}
