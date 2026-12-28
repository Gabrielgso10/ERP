import { Brand } from "@/components/brand";
import { CompanyLogo } from "@/components/company-logo";
import { themeOf } from "@/lib/themes";
import { getCurrentCompany } from "@/server/auth";

export default async function SetupLayout({ children }: { children: React.ReactNode }) {
  const company = await getCurrentCompany();
  return (
    <div data-theme={themeOf(company.theme)} className="min-h-screen bg-slate-50 px-4 py-10 text-slate-900">
      <div className="mx-auto max-w-4xl">
        <div className="mb-8 flex flex-wrap items-center gap-5">
          {company.logoVersion && (
            <CompanyLogo version={company.logoVersion} name={company.tradeName ?? company.name} className="h-16 max-w-48 shadow-sm" />
          )}
          <Brand className="text-2xl text-emerald-900" markClassName="size-9" />
        </div>
        <div className="page-enter">{children}</div>
      </div>
    </div>
  );
}
