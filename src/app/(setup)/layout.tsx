import { Brand } from "@/components/brand";

export default function SetupLayout({ children }: { children: React.ReactNode }) {
  return (
    <div className="min-h-screen bg-slate-50 px-4 py-10">
      <div className="mx-auto max-w-4xl">
        <Brand className="mb-8 text-2xl text-emerald-900" markClassName="size-9" />
        <div className="page-enter">{children}</div>
      </div>
    </div>
  );
}
