import { getCurrentCompany, requireSession } from "@/server/auth";
import { PageHeader } from "@/components/ui";
import { can, canOpenSales } from "@/lib/permissions";
import { Devices } from "./devices";

export const metadata = { title: "Aparelhos" };

export default async function DevicesPage() {
  const session = await requireSession();
  const company = await getCurrentCompany();
  return (
    <>
      <PageHeader title="Aparelhos" />
      <p className="mb-6 max-w-3xl text-sm text-slate-600">
        Impressora, leitor, teclado e mouse ligados a este computador ou celular. As escolhas valem só neste aparelho.
      </p>
      <Devices
        companyName={company.tradeName ?? company.name}
        logoVersion={company.logoVersion}
        printer={canOpenSales(session)}
        sells={can(session, "vender")}
      />
    </>
  );
}
