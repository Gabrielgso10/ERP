import { redirect } from "next/navigation";
import { getCurrentCompany, requireSession } from "@/server/auth";
import { can } from "@/lib/permissions";
import { SetupForm } from "@/components/setup-form";
import { finishOnboarding } from "../../(app)/configuracoes/actions";

export const metadata = { title: "Configurar sua empresa" };

/** Cadastro inicial: o dono escolhe o tipo de negócio e os módulos logo depois de criar a conta. */
export default async function OnboardingPage() {
  const session = await requireSession();
  const company = await getCurrentCompany();
  if (company.onboardedAt || !can(session, "configuracoes")) redirect("/painel");

  return (
    <>
      <h1 className="text-2xl font-semibold text-slate-900">Vamos configurar a {company.name}</h1>
      <p className="mb-8 text-sm text-slate-500">Três escolhas rápidas e o sistema fica com a cara do seu negócio.</p>
      <SetupForm action={finishOnboarding} initialSegment={company.segment === "outro" ? null : company.segment} onboarding />
    </>
  );
}
