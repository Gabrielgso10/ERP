import Link from "next/link";
import { redirect } from "next/navigation";
import { getCurrentCompany, requireSession } from "@/server/auth";
import { APP_NAME, groupNav, navFor } from "@/lib/config";
import { ROLE_LABELS } from "@/lib/permissions";
import { logoutAction } from "../(auth)/actions";
import { AppNav } from "./nav-links";

export default async function AppLayout({ children }: { children: React.ReactNode }) {
  const session = await requireSession();
  const company = await getCurrentCompany();
  if (session.mustChangePassword) redirect("/trocar-senha");
  // Conta nova: o dono passa pelo cadastro inicial (tipo de negócio e módulos) antes de usar.
  if (!company.onboardedAt && session.role !== "staff") redirect("/configurar");
  const groups = groupNav(navFor(company, session.role));

  const header = (
    <div className="min-w-0">
      <Link href="/painel" className="text-lg font-bold text-emerald-700">
        {APP_NAME}
      </Link>
      <p className="truncate text-xs text-slate-500">{company.tradeName ?? company.name}</p>
    </div>
  );
  const footer = (
    <div className="border-t border-slate-200 p-4 text-sm">
      <Link href="/conta" className="block truncate font-medium text-slate-700 hover:text-emerald-700">
        {session.name}
      </Link>
      <p className="text-xs text-slate-500">{ROLE_LABELS[session.role]}</p>
      <div className="mt-2 flex gap-3">
        <Link href="/conta" className="text-slate-500 hover:text-emerald-700">
          Minha conta
        </Link>
        <form action={logoutAction}>
          <button className="text-slate-500 hover:text-red-600">Sair</button>
        </form>
      </div>
    </div>
  );

  return (
    <div className="flex min-h-screen flex-col bg-slate-50 md:flex-row">
      <AppNav groups={groups} header={header} footer={footer} />
      <main className="min-w-0 flex-1 p-4 md:p-8 print:p-0">{children}</main>
    </div>
  );
}
