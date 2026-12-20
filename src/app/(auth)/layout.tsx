import Link from "next/link";
import { redirect } from "next/navigation";
import { APP_NAME } from "@/lib/config";
import { getSession } from "@/server/auth";

export default async function AuthLayout({ children }: { children: React.ReactNode }) {
  // Já logado (sessão válida no banco): vai para o painel.
  if (await getSession()) redirect("/painel");
  return (
    <div className="flex min-h-screen flex-col items-center justify-center bg-slate-50 px-4 py-10">
      <Link href="/" className="mb-6 text-2xl font-bold text-emerald-700">
        {APP_NAME}
      </Link>
      <div className="w-full max-w-md rounded-lg border border-slate-200 bg-white p-6 shadow-sm">{children}</div>
    </div>
  );
}
