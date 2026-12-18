import Link from "next/link";
import { redirect } from "next/navigation";
import { getCurrentCompany, requireSession } from "@/server/auth";
import { APP_NAME, navFor } from "@/lib/config";
import { logoutAction } from "../(auth)/actions";
import { NavLinks } from "./nav-links";

export default async function AppLayout({ children }: { children: React.ReactNode }) {
  const session = await requireSession();
  const company = await getCurrentCompany();
  // Conta nova: o dono passa pelo cadastro inicial (tipo de negócio e módulos) antes de usar.
  if (!company.onboardedAt && session.role !== "staff") redirect("/configurar");
  const nav = navFor(company, session.role);

  return (
    <div className="flex min-h-screen flex-col bg-slate-50 md:flex-row">
      <aside className="border-b border-slate-200 bg-white md:w-60 md:border-r md:border-b-0">
        <div className="p-4">
          <Link href="/painel" className="text-lg font-bold text-emerald-700">
            {APP_NAME}
          </Link>
          <p className="truncate text-xs text-slate-500">{company.name}</p>
        </div>
        <NavLinks items={nav} />
        <div className="border-t border-slate-200 p-4 text-sm">
          <p className="truncate text-slate-700">{session.name}</p>
          <form action={logoutAction}>
            <button className="text-slate-500 hover:text-red-600">Sair</button>
          </form>
        </div>
      </aside>
      <main className="flex-1 p-4 md:p-8">{children}</main>
    </div>
  );
}
