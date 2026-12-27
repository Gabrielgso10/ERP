import { Suspense } from "react";
import Link from "next/link";
import { redirect } from "next/navigation";
import { getCurrentCompany, requireSession } from "@/server/auth";
import { ImagePlus, LogOut } from "lucide-react";
import { Brand } from "@/components/brand";
import { ConfirmHost } from "@/components/confirm";
import { NavProgress } from "@/components/nav-progress";
import { CompanyLogo } from "@/components/company-logo";
import { APP_NAME, groupNav, navFor } from "@/lib/config";
import { isManager, ROLE_LABELS } from "@/lib/permissions";
import { themeOf } from "@/lib/themes";
import { logoutAction } from "../(auth)/actions";
import { AppNav } from "./nav-links";

export default async function AppLayout({ children }: { children: React.ReactNode }) {
  const session = await requireSession();
  const company = await getCurrentCompany();
  if (session.mustChangePassword) redirect("/trocar-senha");
  // Conta nova: o dono passa pelo cadastro inicial (tipo de negócio e módulos) antes de usar.
  if (!company.onboardedAt && session.role !== "staff") redirect("/configurar");
  const groups = groupNav(navFor(company, session.role));

  const companyName = company.tradeName ?? company.name;
  const header = company.logoVersion ? (
    <div className="flex min-w-0 items-center gap-3 md:flex-col md:items-stretch md:gap-2">
      <Link href="/painel" className="shrink-0 rounded-md" title="Ir para o painel">
        <CompanyLogo version={company.logoVersion} name={companyName} className="h-10 max-w-32 md:h-16 md:w-full md:max-w-none" />
      </Link>
      <div className="min-w-0">
        <p className="truncate text-sm font-semibold">{companyName}</p>
        <p className="text-xs text-emerald-100/70">{APP_NAME}</p>
      </div>
    </div>
  ) : (
    <div className="flex min-w-0 items-center gap-3">
      {isManager(session.role) && (
        <Link
          href="/configuracoes#aparencia"
          aria-label="Adicionar a logo da empresa"
          title="Adicionar a logo da empresa"
          className="grid size-10 shrink-0 place-items-center rounded-md border border-dashed border-white/30 text-emerald-50/75 hover:border-honey hover:text-honey"
        >
          <ImagePlus className="size-5" aria-hidden />
        </Link>
      )}
      <div className="min-w-0">
        <Link href="/painel" className="block">
          <Brand className="text-base" markClassName="size-5" />
        </Link>
        <p className="mt-0.5 truncate text-xs text-emerald-100/70">{companyName}</p>
      </div>
    </div>
  );
  const initials = session.name
    .split(" ")
    .filter(Boolean)
    .map((w) => w[0])
    .filter((_, i, all) => i === 0 || i === all.length - 1)
    .join("")
    .toUpperCase();
  const footer = (
    <div className="flex items-center gap-3 border-t border-white/10 px-4 py-3 text-sm">
      <Link href="/conta" className="group flex min-w-0 flex-1 items-center gap-3">
        <span aria-hidden className="grid size-9 shrink-0 place-items-center rounded-full bg-emerald-800 text-xs font-bold text-honey">
          {initials}
        </span>
        <span className="min-w-0">
          <span className="block truncate font-medium group-hover:underline">{session.name}</span>
          <span className="block text-xs text-emerald-100/60">{ROLE_LABELS[session.role]} · Minha conta</span>
        </span>
      </Link>
      <form action={logoutAction}>
        <button className="rounded-md p-2 text-emerald-50/75 hover:bg-white/10 hover:text-white" aria-label="Sair" title="Sair">
          <LogOut className="size-4" aria-hidden />
        </button>
      </form>
    </div>
  );

  return (
    <div data-app-theme data-theme={themeOf(company.theme)} className="flex min-h-screen flex-col bg-slate-50 text-slate-900 md:flex-row print:flex-col">
      <Suspense>
        <NavProgress />
      </Suspense>
      <AppNav groups={groups} header={header} footer={footer} />
      {/* Ao imprimir uma tela, o menu some e a folha leva a identificação da empresa. */}
      <div className="hidden items-center gap-3 border-b border-slate-300 pb-3 print:mb-4 print:flex">
        {company.logoVersion && <CompanyLogo version={company.logoVersion} name={companyName} className="h-14 max-w-48" />}
        <strong>{companyName}</strong>
      </div>
      <main className="page-enter min-w-0 flex-1 p-4 md:p-8 print:p-0">{children}</main>
      <ConfirmHost />
    </div>
  );
}
