import { eq } from "drizzle-orm";
import { db, schema } from "@/db";
import { requireSession } from "@/server/auth";
import { Button, ButtonLink, Card, PageHeader } from "@/components/ui";
import { accessLabel } from "@/lib/permissions";
import { ChangePasswordForm, ProfileForm, RecoveryCodeForm } from "./account-forms";
import { logoutEverywhere } from "./actions";

export const metadata = { title: "Minha conta" };

export default async function AccountPage() {
  const session = await requireSession();
  const [user] = await db
    .select({ email: schema.users.email, recoveryCodeHash: schema.users.recoveryCodeHash })
    .from(schema.users)
    .where(eq(schema.users.id, session.userId))
    .limit(1);

  return (
    <>
      <PageHeader title="Minha conta" />
      <p className="mb-6 text-sm text-slate-500">
        {user?.email} · {accessLabel(session)}
      </p>
      <div className="grid gap-6 lg:grid-cols-2">
        <Card>
          <h2 className="mb-4 font-semibold">Dados</h2>
          <ProfileForm name={session.name} />
        </Card>
        <Card>
          <h2 className="mb-4 font-semibold">Trocar senha</h2>
          <ChangePasswordForm />
        </Card>
        {session.role === "owner" && (
          <Card id="recuperacao" className="lg:col-span-2">
            <h2 className="mb-1 font-semibold">Código de recuperação</h2>
            <p className="mb-3 text-sm text-slate-500">
              Se você esquecer a senha, este código permite criar outra na tela de entrada, sem depender de ninguém.
            </p>
            <RecoveryCodeForm exists={Boolean(user?.recoveryCodeHash)} />
          </Card>
        )}
        <Card className="lg:col-span-2">
          <h2 className="mb-1 font-semibold">Impressora, leitor e teclado</h2>
          <p className="mb-3 text-sm text-slate-500">Conecte e teste os aparelhos ligados a este computador ou celular.</p>
          <ButtonLink href="/aparelhos" variant="secondary">
            Abrir Aparelhos
          </ButtonLink>
        </Card>
        <Card className="lg:col-span-2">
          <h2 className="mb-1 font-semibold">Sair de todos os aparelhos</h2>
          <p className="mb-3 text-sm text-slate-500">
            Use se esqueceu o sistema aberto em outro computador ou celular. Você também sai deste.
          </p>
          <form action={logoutEverywhere}>
            <Button variant="secondary">Sair de todos os aparelhos</Button>
          </form>
        </Card>
      </div>
    </>
  );
}
