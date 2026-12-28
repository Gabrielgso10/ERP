import { redirect } from "next/navigation";
import { requireSignedIn } from "@/server/auth";
import { ChangePasswordForm } from "../../(app)/conta/account-forms";

export const metadata = { title: "Crie sua senha" };

/** Primeiro acesso com senha provisória: a pessoa cria a própria senha antes de usar o sistema. */
export default async function ForcedPasswordPage() {
  const session = await requireSignedIn();
  if (!session.mustChangePassword) redirect("/painel");
  return (
    <div className="max-w-md">
      <h1 className="text-2xl font-semibold text-slate-900">Olá, {session.name.split(" ")[0]}!</h1>
      <p className="mb-6 text-sm text-slate-500">
        Você entrou com uma senha provisória. Crie a sua senha para continuar.
      </p>
      <ChangePasswordForm forced />
    </div>
  );
}
