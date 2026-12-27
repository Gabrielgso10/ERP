import { requirePermission } from "@/server/auth";
import { getFiscalSettings, toFiscalConfig } from "@/server/fiscal/settings";
import { opensslAvailable } from "@/server/fiscal/clients";
import { ButtonLink, Card, PageHeader } from "@/components/ui";
import { fiscalProblems, FISCAL_ENV_LABELS } from "@/lib/fiscal/venda";
import { formatDocument } from "@/lib/format";
import { CertificateForm, FiscalSettingsForm, type FiscalFormValues } from "./fiscal-forms";

export const metadata = { title: "Nota fiscal" };

export default async function FiscalSettingsPage() {
  const session = await requirePermission("configuracoes");
  const settings = await getFiscalSettings(session.companyId);
  const config = settings ? toFiscalConfig(settings) : null;

  const initial: FiscalFormValues = settings
    ? (() => {
        // eslint-disable-next-line @typescript-eslint/no-unused-vars
        const { certEnc, certPasswordEnc, cscEnc, certValidTo, updatedAt, companyId, ...rest } = settings;
        return { ...rest, cnpj: rest.cnpj ? formatDocument(rest.cnpj) : null };
      })()
    : { environment: "simulacao", crt: 1, simplesOption: 3, nfceSeries: "1", dpsSeries: "1", defaultCfop: "5102", defaultCsosn: "102" };

  const checks = config
    ? ([
        settings!.nfceEnabled ? ["NFC-e", fiscalProblems(config, "nfce")] : null,
        settings!.nfseEnabled ? ["NFS-e", fiscalProblems(config, "nfse")] : null,
      ].filter(Boolean) as [string, string[]][])
    : [];
  // Só importa para envio real; a simulação não usa o certificado.
  const missingOpenssl = !!settings && settings.environment !== "simulacao" && !opensslAvailable();
  if (missingOpenssl) checks.push(["Servidor", ["o programa openssl (necessário para ler o certificado A1; no Windows, instale o Git for Windows ou o OpenSSL e inclua no PATH)"]]);

  // As ações recusam do mesmo jeito; aqui só evita mostrar formulários que não vão salvar.
  const locked = settings?.environment === "producao" && session.role !== "owner";

  return (
    <>
      <PageHeader title="Nota fiscal" actions={<ButtonLink href="/configuracoes" variant="secondary">Voltar</ButtonLink>} />
      <p className="mb-6 max-w-3xl text-sm text-slate-500">
        Emissor próprio e gratuito: a NFC-e vai direto para a SEFAZ do seu estado e a NFS-e para o emissor nacional do
        governo. Não há tarifa por nota. Você só precisa do certificado digital A1 da empresa e, para NFC-e, do CSC gerado
        no portal da SEFAZ. Ambiente atual: <strong>{FISCAL_ENV_LABELS[settings?.environment ?? "simulacao"]}</strong>.
      </p>
      {checks.length > 0 && (
        <Card className="mb-6 text-sm">
          <h2 className="mb-2 font-semibold">Pronto para emitir?</h2>
          <ul className="space-y-1">
            {checks.map(([label, problems]) => (
              <li key={label}>
                {problems.length === 0 ? (
                  <span className="text-success-700">✓ {label}: tudo certo.</span>
                ) : (
                  <span className="text-amber-800">
                    ⚠ {label}: falta {problems.join(", ")}.
                  </span>
                )}
              </li>
            ))}
          </ul>
        </Card>
      )}
      <div className="grid gap-6 xl:grid-cols-3">
        <div className="xl:col-span-2">
          {locked ? (
            <Card className="text-sm text-slate-600">A emissão está em produção. Só o administrador pode mudar a configuração fiscal e o certificado.</Card>
          ) : (
            <FiscalSettingsForm initial={initial} hasCsc={!!settings?.cscEnc} isOwner={session.role === "owner"} />
          )}
        </div>
        <div className="flex flex-col gap-6">
          {!locked && (
            <CertificateForm
              subject={settings?.certSubject ?? null}
              validTo={settings?.certValidTo ? settings.certValidTo.toLocaleDateString("pt-BR", { timeZone: "America/Sao_Paulo" }) : null}
            />
          )}
          <Card className="text-sm text-slate-600">
            <h2 className="mb-2 font-semibold text-slate-900">Passo a passo para homologar</h2>
            <ol className="list-decimal space-y-1 pl-5">
              <li>Preencha os dados da empresa exatamente como no cartão CNPJ.</li>
              <li>Envie o certificado A1 (.pfx) e a senha.</li>
              <li>NFC-e: gere o CSC de homologação no portal da SEFAZ e informe aqui.</li>
              <li>Confirme com o contador o CFOP, CSOSN, NCM dos produtos e o código dos serviços.</li>
              <li>Troque o ambiente para Homologação, faça uma venda e emita pela tela da venda.</li>
              <li>Antes de Produção, cumpra o portão fiscal com o contador (ver docs/nota-fiscal.md). Só então o administrador troca para Produção.</li>
            </ol>
          </Card>
        </div>
      </div>
    </>
  );
}
