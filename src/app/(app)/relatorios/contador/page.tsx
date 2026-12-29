import { requirePermission } from "@/server/auth";
import { loadAccountantMonth } from "@/server/accountant";
import { monthLabel, monthOptions, resolveMonth } from "@/lib/accountant";
import { formatMoney } from "@/lib/format";
import { can } from "@/lib/permissions";
import { Button, ButtonLink, Card, PageHeader, Select } from "@/components/ui";

export const metadata = { title: "Arquivo para o contador" };

export default async function AccountantPage({ searchParams }: { searchParams: Promise<{ mes?: string }> }) {
  await requirePermission("notas");
  const session = await requirePermission("relatorios");
  const { mes } = await searchParams;
  const period = resolveMonth(mes) ?? resolveMonth(undefined)!;
  const data = await loadAccountantMonth(session.companyId, period, { receivables: can(session, "financeiro") });
  const { goods, services, totalCents, count } = data.totals;
  const options = monthOptions();
  if (!options.some((o) => o.value === period.month)) options.push({ value: period.month, label: monthLabel(period.month) });
  const xmls = data.docs.filter((d) => d.xmlPath).length + [...data.docs, ...data.lateCancels].filter((d) => d.cancelPath).length;
  const cards = [
    { label: "Faturamento", value: totalCents, hint: `${count} ${count === 1 ? "venda" : "vendas"}` },
    { label: "Mercadorias", value: goods.totalCents, hint: `${formatMoney(goods.withNoteCents)} com nota` },
    { label: "Serviços", value: services.totalCents, hint: `${formatMoney(services.withNoteCents)} com nota` },
    { label: "Sem nota fiscal", value: goods.withoutNoteCents + services.withoutNoteCents, hint: "mercadorias e serviços" },
  ];

  return (
    <>
      <PageHeader
        title="Arquivo para o contador"
        actions={
          <ButtonLink href="/relatorios" variant="secondary">
            Voltar aos relatórios
          </ButtonLink>
        }
      />
      <form action="/relatorios/contador" className="mb-6 flex flex-wrap items-end gap-2">
        <label className="flex flex-col gap-1 text-sm">
          <span className="text-slate-600">Mês</span>
          <Select key={period.month} name="mes" defaultValue={period.month}>
            {options.map((o) => (
              <option key={o.value} value={o.value}>
                {o.label}
              </option>
            ))}
          </Select>
        </label>
        <Button variant="secondary">Ver mês</Button>
      </form>

      <div className="mb-6 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        {cards.map((c) => (
          <Card key={c.label}>
            <p className="text-sm text-slate-500">{c.label}</p>
            <p className="text-2xl font-semibold">{formatMoney(c.value)}</p>
            <p className="text-xs text-slate-500">{c.hint}</p>
          </Card>
        ))}
      </div>

      {data.warnings.length > 0 && (
        <Card className="mb-6">
          <h2 className="mb-2 font-semibold">Confira antes de enviar</h2>
          <ul className="list-disc space-y-1 pl-5 text-sm text-slate-700">
            {data.warnings.map((w) => (
              <li key={w}>{w}</li>
            ))}
          </ul>
        </Card>
      )}

      <Card>
        <h2 className="mb-2 font-semibold">{monthLabel(period.month)}</h2>
        <p className="mb-4 text-sm text-slate-600">
          Planilha do Excel com resumo, vendas por dia, vendas, produtos com NCM, CFOP e CSOSN, serviços, notas fiscais e vendas canceladas.{" "}
          {xmls > 0 ? `Vai junto com ${xmls} ${xmls === 1 ? "XML de nota" : "XMLs de notas"} em um arquivo ZIP.` : "Quando houver notas no mês, os XMLs vão junto em um arquivo ZIP."}
        </p>
        <a href={`/relatorios/contador/baixar?mes=${period.month}`} className="tap inline-flex items-center justify-center rounded-md bg-emerald-600 px-4 py-2 text-sm font-semibold text-white shadow-sm hover:bg-emerald-700 hover:shadow-md active:scale-[0.98]">
          {xmls > 0 ? "Baixar planilha e XMLs (ZIP)" : "Baixar planilha (Excel)"}
        </a>
      </Card>
    </>
  );
}
