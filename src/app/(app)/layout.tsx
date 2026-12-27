import { Suspense } from "react";
import Link from "next/link";
import { redirect } from "next/navigation";
import { getCurrentCompany, requireSession } from "@/server/auth";
import { LogOut } from "lucide-react";
import { Brand } from "@/components/brand";
import { ConfirmHost } from "@/components/confirm";
import { NavProgress } from "@/components/nav-progress";
import { groupNav, navFor } from "@/lib/config";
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
      <Link href="/painel" className="block">
        <Brand className="text-lg" markClassName="size-6" />
      </Link>
      <p className="mt-0.5 truncate text-xs text-emerald-100/60">{company.tradeName ?? company.name}</p>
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
    <div className="flex min-h-screen flex-col bg-slate-50 md:flex-row">
      <Suspense>
        <NavProgress />
      </Suspense>
      <AppNav groups={groups} header={header} footer={footer} />
      <main className="page-enter min-w-0 flex-1 p-4 md:p-8 print:p-0">{children}</main>
      <ConfirmHost />
    </div>
  );
}
