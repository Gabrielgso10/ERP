"use client";

import { CSOSN_ACEITOS } from "@/lib/fiscal/csosn";
import { useActionState, useTransition } from "react";
import { askConfirm } from "@/components/confirm";
import { Button, Card, Field, FormMessage, Input, Select } from "@/components/ui";
import { FISCAL_ENV_LABELS } from "@/lib/fiscal/venda";
import { removeCertificate, saveFiscalSettings, uploadCertificate } from "./actions";

export type FiscalFormValues = Record<string, string | boolean | number | null>;

export function FiscalSettingsForm({ initial, hasCsc, isOwner }: { initial: FiscalFormValues; hasCsc: boolean; isOwner: boolean }) {
  const [state, action, pending] = useActionState(saveFiscalSettings, {});
  const e = state.errors ?? {};
  const v = (k: string) => state.values?.[k] ?? (initial[k] == null ? "" : String(initial[k]));
  const on = (k: string) => (state.values ? state.values[k] === "on" : !!initial[k]);

  return (
    <form action={action} className="flex flex-col gap-6">
      <FormMessage message={state.message} ok={state.ok} />
      <Card className="grid gap-4 md:grid-cols-2">
        <h2 className="font-semibold md:col-span-2">O que emitir</h2>
        <Field label="Ambiente" name="environment" error={e.environment} className="md:col-span-2"
          hint="Comece em Simulação para treinar. Homologação exige certificado e não tem valor fiscal. Produção emite nota de verdade.">
          <Select name="environment" defaultValue={v("environment") || "simulacao"}>
            {Object.entries(FISCAL_ENV_LABELS).map(([k, label]) => (
              <option key={k} value={k} disabled={k === "producao" && !isOwner}>
                {label}
              </option>
            ))}
          </Select>
        </Field>
        <label className="flex items-center gap-2 text-sm">
          <input type="checkbox" name="nfceEnabled" defaultChecked={on("nfceEnabled")} /> NFC-e (venda de produtos no balcão)
        </label>
        <label className="flex items-center gap-2 text-sm">
          <input type="checkbox" name="nfseEnabled" defaultChecked={on("nfseEnabled")} /> NFS-e nacional (serviços)
        </label>
        <label className="flex items-center gap-2 text-sm md:col-span-2">
          <input type="checkbox" name="autoEmit" defaultChecked={on("autoEmit")} /> Emitir sozinho ao finalizar a venda no PDV
        </label>
      </Card>

      <Card className="grid gap-4 md:grid-cols-6">
        <h2 className="font-semibold md:col-span-6">Dados da empresa (como no CNPJ)</h2>
        <Field label="Razão social" name="legalName" error={e.legalName} className="md:col-span-4">
          <Input name="legalName" defaultValue={v("legalName")} />
        </Field>
        <Field label="CNPJ" name="cnpj" error={e.cnpj} hint="CNPJ alfanumérico disponível somente em simulação." className="md:col-span-2">
          <Input name="cnpj" defaultValue={v("cnpj")} />
        </Field>
        <Field label="Nome fantasia" name="tradeName" error={e.tradeName} className="md:col-span-2">
          <Input name="tradeName" defaultValue={v("tradeName")} />
        </Field>
        <Field label="Inscrição estadual" name="stateRegistration" error={e.stateRegistration} className="md:col-span-2" hint="Obrigatória para NFC-e.">
          <Input name="stateRegistration" defaultValue={v("stateRegistration")} />
        </Field>
        <Field label="Inscrição municipal" name="municipalRegistration" error={e.municipalRegistration} className="md:col-span-2">
          <Input name="municipalRegistration" defaultValue={v("municipalRegistration")} />
        </Field>
        <Field label="Regime (CRT)" name="crt" error={e.crt} className="md:col-span-3">
          <Select name="crt" defaultValue={v("crt") || "1"}>
            <option value="1">1 - Simples Nacional</option>
            <option value="2">2 - Simples Nacional, excesso de sublimite</option>
            <option value="4">4 - MEI</option>
          </Select>
        </Field>
        <Field label="Simples Nacional na NFS-e" name="simplesOption" error={e.simplesOption} className="md:col-span-3">
          <Select name="simplesOption" defaultValue={v("simplesOption") || "3"}>
            <option value="3">ME/EPP optante</option>
            <option value="2">MEI</option>
            <option value="1">Não optante</option>
          </Select>
        </Field>
        <Field label="Rua" name="street" error={e.street} className="md:col-span-3">
          <Input name="street" defaultValue={v("street")} />
        </Field>
        <Field label="Número" name="number" error={e.number} className="md:col-span-1">
          <Input name="number" defaultValue={v("number")} />
        </Field>
        <Field label="Complemento" name="complement" error={e.complement} className="md:col-span-2">
          <Input name="complement" defaultValue={v("complement")} />
        </Field>
        <Field label="Bairro" name="district" error={e.district} className="md:col-span-2">
          <Input name="district" defaultValue={v("district")} />
        </Field>
        <Field label="Cidade" name="city" error={e.city} className="md:col-span-2">
          <Input name="city" defaultValue={v("city")} />
        </Field>
        <Field label="UF" name="state" error={e.state} className="md:col-span-1">
          <Input name="state" maxLength={2} defaultValue={v("state")} />
        </Field>
        <Field label="CEP" name="zipCode" error={e.zipCode} className="md:col-span-1">
          <Input name="zipCode" defaultValue={v("zipCode")} />
        </Field>
        <Field label="Código IBGE do município" name="cityIbge" error={e.cityIbge} className="md:col-span-2"
          hint="7 dígitos. Ex.: São Paulo 3550308. Consulte em ibge.gov.br.">
          <Input name="cityIbge" defaultValue={v("cityIbge")} />
        </Field>
        <Field label="Telefone" name="phone" error={e.phone} className="md:col-span-2">
          <Input name="phone" defaultValue={v("phone")} />
        </Field>
      </Card>

      <Card className="grid gap-4 md:grid-cols-6">
        <h2 className="font-semibold md:col-span-6">NFC-e (produtos)</h2>
        <Field label="Série" name="nfceSeries" error={e.nfceSeries} className="md:col-span-1">
          <Input name="nfceSeries" defaultValue={v("nfceSeries") || "1"} />
        </Field>
        <Field label="ID do CSC" name="cscId" error={e.cscId} className="md:col-span-2" hint="Gerado no portal da SEFAZ do seu estado.">
          <Input name="cscId" defaultValue={v("cscId")} />
        </Field>
        <Field label="CSC (token)" name="csc" error={e.csc} className="md:col-span-3"
          hint={hasCsc ? "Já informado. Deixe em branco para manter." : "Guardado cifrado."}>
          <Input name="csc" type="password" autoComplete="off" placeholder={hasCsc ? "••••••••" : ""} />
        </Field>
        <Field label="CFOP padrão" name="defaultCfop" error={e.defaultCfop} className="md:col-span-2" hint="5102 = venda de mercadoria. 5405 = com ST.">
          <Input name="defaultCfop" defaultValue={v("defaultCfop") || "5102"} />
        </Field>
        <Field label="CSOSN padrão" name="defaultCsosn" error={e.defaultCsosn} className="md:col-span-2" hint={`Códigos aceitos: ${CSOSN_ACEITOS}. Confirme o código com a contabilidade.`}>
          <Input name="defaultCsosn" defaultValue={v("defaultCsosn") || "102"} />
        </Field>
        <Field label="NCM padrão" name="defaultNcm" error={e.defaultNcm} className="md:col-span-2" hint="Usado em produto sem NCM. Ex.: 19052090 (pães).">
          <Input name="defaultNcm" defaultValue={v("defaultNcm")} />
        </Field>
      </Card>

      <Card className="grid gap-4 md:grid-cols-6">
        <h2 className="font-semibold md:col-span-6">NFS-e nacional (serviços)</h2>
        <Field label="Série da DPS" name="dpsSeries" error={e.dpsSeries} className="md:col-span-2">
          <Input name="dpsSeries" defaultValue={v("dpsSeries") || "1"} />
        </Field>
        <Field label="Código de tributação nacional padrão" name="defaultServiceCode" error={e.defaultServiceCode} className="md:col-span-4"
          hint="6 dígitos (cTribNac). Ex.: 060101 = barbearia, cabeleireiros, manicure. Confirme com o contador.">
          <Input name="defaultServiceCode" defaultValue={v("defaultServiceCode")} />
        </Field>
      </Card>

      <div>
        <Button disabled={pending}>{pending ? "Salvando..." : "Salvar configuração fiscal"}</Button>
      </div>
    </form>
  );
}

export function CertificateForm({ subject, validTo }: { subject: string | null; validTo: string | null }) {
  const [state, action, pending] = useActionState(uploadCertificate, {});
  const [removing, start] = useTransition();
  return (
    <Card>
      <h2 className="mb-1 font-semibold">Certificado digital A1</h2>
      <p className="mb-3 text-sm text-slate-500">
        O arquivo .pfx e a senha ficam cifrados no banco e só são usados para assinar as notas da sua empresa.
      </p>
      {subject && (
        <p className="mb-3 rounded-md bg-slate-50 px-3 py-2 text-sm">
          <strong>{subject}</strong>
          <br />
          Válido até {validTo}
        </p>
      )}
      <form action={action} className="grid gap-3">
        <FormMessage message={state.message} ok={state.ok} />
        <Field label={subject ? "Trocar certificado (.pfx)" : "Arquivo do certificado (.pfx)"} name="certificate" error={state.errors?.certificate}>
          <Input name="certificate" type="file" accept=".pfx,.p12,application/x-pkcs12" className="w-full min-w-0" />
        </Field>
        <Field label="Senha do certificado" name="password" error={state.errors?.password}>
          <Input name="password" type="password" autoComplete="off" className="w-full min-w-0" />
        </Field>
        <div className="flex gap-2">
          <Button disabled={pending}>{pending ? "Conferindo..." : "Enviar certificado"}</Button>
          {subject && (
            <Button
              type="button"
              variant="secondary"
              disabled={removing}
              onClick={async () => {
                if (await askConfirm({ message: "Remover o certificado? A emissão volta para simulação.", confirmLabel: "Remover certificado", danger: true })) start(() => removeCertificate());
              }}
            >
              Remover
            </Button>
          )}
        </div>
      </form>
    </Card>
  );
}
