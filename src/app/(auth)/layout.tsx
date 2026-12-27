import Link from "next/link";
import { redirect } from "next/navigation";
import { Brand } from "@/components/brand";
import { SampleReceipt } from "@/components/receipt";
import { getSession } from "@/server/auth";

export default async function AuthLayout({ children }: { children: React.ReactNode }) {
  // Já logado (sessão válida no banco): vai para o painel.
  if (await getSession()) redirect("/painel");
  return (
    <div className="grid min-h-screen lg:grid-cols-2">
      <aside className="hidden flex-col overflow-hidden bg-emerald-950 p-12 text-white lg:flex">
        <Link href="/" className="self-start">
          <Brand className="text-2xl" markClassName="size-9" />
        </Link>
        <div className="my-auto flex flex-col items-center gap-12 py-10">
          <SampleReceipt
            className="w-72"
            title="Padaria da Esquina"
            lines={[
              { label: "8 pães franceses", cents: 640 },
              { label: "2 cafés com leite", cents: 1300 },
              { label: "Bolo de cenoura", cents: 1495 },
            ]}
          />
          <p className="max-w-sm text-center font-display text-2xl leading-snug font-semibold text-balance">
            Da primeira venda do dia ao fechamento do caixa, no mesmo lugar.
          </p>
        </div>
      </aside>
      <main className="flex flex-col items-center justify-center px-4 py-10">
        <Link href="/" className="mb-8 text-emerald-900 lg:hidden">
          <Brand className="text-2xl" markClassName="size-9" />
        </Link>
        <div className="w-full max-w-md animate-rise rounded-lg border border-slate-200 bg-white p-6 shadow-md sm:p-8">{children}</div>
      </main>
    </div>
  );
}
