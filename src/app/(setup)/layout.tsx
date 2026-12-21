import { APP_NAME } from "@/lib/config";

export default function SetupLayout({ children }: { children: React.ReactNode }) {
  return (
    <div className="min-h-screen bg-slate-50 px-4 py-10">
      <div className="mx-auto max-w-4xl">
        <p className="mb-6 text-2xl font-bold text-emerald-700">{APP_NAME}</p>
        {children}
      </div>
    </div>
  );
}
