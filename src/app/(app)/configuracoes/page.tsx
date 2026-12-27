import { getCurrentCompany, requirePermission } from "@/server/auth";
import { listCategoryRows } from "@/server/setup";
import { ButtonLink, Card, PageHeader } from "@/components/ui";
import { SetupForm } from "@/components/setup-form";
import { themeOf } from "@/lib/themes";
import { companyModules, companyTerms } from "@/lib/segments";
import { saveSettings } from "./actions";
import { LogoForm, ThemePicker } from "./appearance";
import { CategoryManager, SampleDataButton } from "./category-manager";

export const metadata = { title: "Configurações" };

export default async function SettingsPage() {
  const session = await requirePermission("configuracoes");
  const company = await getCurrentCompany();
  const categories = await listCategoryRows(session.companyId);

  return (
    <>
      <PageHeader
        title="Configurações"
        actions={
          <>
            <ButtonLink href="/configuracoes/fiscal" variant="secondary">
              Nota fiscal
            </ButtonLink>
            <ButtonLink href="/aparelhos" variant="secondary">
              Aparelhos
            </ButtonLink>
            <ButtonLink href="/equipe" variant="secondary">
              Equipe e acessos
            </ButtonLink>
          </>
        }
      />
      <div className="flex max-w-4xl flex-col gap-10">
        <section id="aparencia" className="scroll-mt-20 space-y-6">
          <h2 className="text-xl font-bold">Aparência</h2>
          <LogoForm version={company.logoVersion} name={company.tradeName ?? company.name} />
          <ThemePicker current={themeOf(company.theme)} />
        </section>
        <SetupForm
          action={saveSettings}
          initialSegment={company.segment}
          initialModules={companyModules(company)}
          terms={companyTerms(company)}
        />
        <section>
          <h2 className="mb-1 font-semibold">Categorias</h2>
          <p className="mb-3 text-sm text-slate-500">
            Aparecem como sugestão nos cadastros de produtos, serviços e contas. Apagar uma categoria não altera o que já foi cadastrado.
          </p>
          <CategoryManager categories={categories.map((c) => ({ id: c.id, kind: c.kind, name: c.name }))} />
        </section>
        <section>
          <h2 className="mb-1 font-semibold">Dados de exemplo</h2>
          <Card className="text-sm">
            <p className="mb-3 text-slate-500">
              Cria os produtos, serviços e profissionais de exemplo do seu tipo de negócio que ainda não existem. Bom para treinar a equipe.
            </p>
            <SampleDataButton />
          </Card>
        </section>
      </div>
    </>
  );
}
