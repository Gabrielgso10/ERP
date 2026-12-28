"use client";

import { useActionState, useState } from "react";
import { Check } from "lucide-react";
import { Button, Card, FormMessage, Input, cx } from "@/components/ui";
import {
  MODULES,
  normalizeModules,
  SEGMENT_PROFILES,
  SEGMENT_VALUES,
  TERM_FIELDS,
  type ModuleKey,
  type Segment,
  type Terms,
} from "@/lib/segments";
import type { FormState } from "@/lib/validators";

type Props = {
  action: (prev: FormState, form: FormData) => Promise<FormState>;
  initialSegment: Segment | null;
  initialModules?: ModuleKey[];
  /** Termos atuais da empresa (só em Configurações). */
  terms?: Terms;
  onboarding?: boolean;
};

/**
 * Escolha do tipo de negócio + módulos (+ nomes das telas em Configurações).
 * Ao trocar o segmento, os módulos voltam ao padrão dele.
 */
export function SetupForm({ action, initialSegment, initialModules, terms, onboarding }: Props) {
  const [state, formAction, pending] = useActionState(action, {});
  const [segment, setSegment] = useState<Segment | null>(initialSegment);
  const [modules, setModules] = useState<ModuleKey[]>(
    initialModules ?? (initialSegment ? SEGMENT_PROFILES[initialSegment].modules : []),
  );
  const [termsKey, setTermsKey] = useState(0);

  function pickSegment(s: Segment) {
    setSegment(s);
    setModules(SEGMENT_PROFILES[s].modules);
    setTermsKey((k) => k + 1); // termos voltam ao padrão do novo segmento
  }

  function toggle(key: ModuleKey, on: boolean) {
    setModules((cur) => {
      let next = on ? [...cur, key] : cur.filter((k) => k !== key);
      // Desligar serviços desliga a agenda, que depende deles.
      if (!on) next = next.filter((k) => !MODULES.find((m) => m.key === k)?.requires?.includes(key));
      return normalizeModules(next);
    });
  }

  const shownTerms = segment
    ? termsKey === 0 && terms
      ? terms
      : SEGMENT_PROFILES[segment].terms
    : null;

  return (
    <form action={formAction} className="flex flex-col gap-6">
      <FormMessage message={state.message} ok={state.ok} />
      <section>
        <h2 className="mb-1 font-semibold">{onboarding ? "1. Qual é o seu negócio?" : "Tipo de negócio"}</h2>
        <p className="mb-3 text-sm text-slate-500">Isso ajusta o menu, os nomes das telas e as categorias. Dá para mudar depois.</p>
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {SEGMENT_VALUES.map((s) => (
            <label
              key={s}
              className={cx(
                "relative cursor-pointer rounded-lg border bg-white p-4 text-sm shadow-sm transition duration-200 hover:-translate-y-0.5 hover:shadow-md has-focus-visible:ring-4 has-focus-visible:ring-emerald-600/30",
                segment === s ? "border-emerald-600 ring-2 ring-emerald-600/25" : "border-slate-200 hover:border-emerald-400",
              )}
            >
              <input type="radio" name="segment" value={s} checked={segment === s} onChange={() => pickSegment(s)} className="sr-only" />
              {segment === s && (
                <span className="absolute top-3 right-3 grid size-5 animate-pop place-items-center rounded-full bg-emerald-600 text-white">
                  <Check className="size-3" strokeWidth={3} aria-hidden />
                </span>
              )}
              <span className="block pr-6 font-semibold text-slate-900">{SEGMENT_PROFILES[s].label}</span>
              <span className="text-slate-500">{SEGMENT_PROFILES[s].pitch}</span>
            </label>
          ))}
        </div>
      </section>

      {segment && (
        <section className="animate-rise">
          <h2 className="mb-1 font-semibold">{onboarding ? "2. O que você vai usar?" : "Módulos"}</h2>
          <p className="mb-3 text-sm text-slate-500">
            Vendas, caixa e clientes estão sempre ligados. Desligar um módulo só esconde as telas: nenhum dado é apagado.
          </p>
          <div className="grid gap-2 sm:grid-cols-2">
            {MODULES.map((m) => (
              <label key={m.key} className="flex items-start gap-3 cursor-pointer rounded-lg border border-slate-200 bg-white p-3 text-sm transition hover:border-emerald-400 has-checked:border-emerald-300 has-checked:bg-emerald-50/50">
                <input
                  type="checkbox"
                  name="modules"
                  value={m.key}
                  checked={modules.includes(m.key)}
                  onChange={(e) => toggle(m.key, e.target.checked)}
                  className="mt-1"
                />
                <span>
                  <span className="block font-medium">{m.label}</span>
                  <span className="text-slate-500">{m.description}</span>
                  {m.requires && <span className="block text-xs text-slate-400">Liga junto: {MODULES.filter((o) => m.requires?.includes(o.key)).map((o) => o.label.toLowerCase()).join(", ")}</span>}
                </span>
              </label>
            ))}
          </div>
        </section>
      )}

      {segment && onboarding && (
        <section className="animate-rise">
          <h2 className="mb-1 font-semibold">3. Quer começar com exemplos?</h2>
          <label className="flex items-start gap-3 cursor-pointer rounded-lg border border-slate-200 bg-white p-3 text-sm transition hover:border-emerald-400 has-checked:border-emerald-300 has-checked:bg-emerald-50/50">
            <input type="checkbox" name="sample" defaultChecked className="mt-1" />
            <span>
              <span className="block font-medium">Criar cadastros de exemplo de {SEGMENT_PROFILES[segment].label.toLowerCase()}</span>
              <span className="text-slate-500">{sampleSummary(segment, modules)} Você edita ou apaga quando quiser.</span>
            </span>
          </label>
        </section>
      )}

      {segment && shownTerms && !onboarding && (
        <section key={termsKey}>
          <h2 className="mb-1 font-semibold">Nomes nas telas</h2>
          <p className="mb-3 text-sm text-slate-500">Troque para o jeito que sua equipe fala (ex.: &quot;Cabeleireira&quot; em vez de &quot;Profissional&quot;).</p>
          <Card className="grid gap-3 sm:grid-cols-2">
            {TERM_FIELDS.map((f) => (
              <label key={f.key} className="flex flex-col gap-1 text-sm">
                <span className="text-slate-600">{f.label}</span>
                <Input name={`term_${f.key}`} defaultValue={shownTerms[f.key]} maxLength={40} />
              </label>
            ))}
          </Card>
        </section>
      )}

      <div>
        <Button disabled={pending || !segment}>{pending ? "Salvando..." : onboarding ? "Começar a usar" : "Salvar configurações"}</Button>
      </div>
    </form>
  );
}

function sampleSummary(segment: Segment, modules: ModuleKey[]) {
  const s = SEGMENT_PROFILES[segment].sample;
  const parts: string[] = [];
  if (modules.includes("produtos") && s.products.length) parts.push(`${s.products.length} produtos (${s.products.slice(0, 3).map((p) => p.name).join(", ")}...)`);
  if (modules.includes("servicos") && s.services.length) parts.push(`${s.services.length} serviços (${s.services.slice(0, 3).map((p) => p.name).join(", ")}...)`);
  if (modules.includes("agenda") && s.professionals.length) parts.push("um profissional com expediente");
  parts.push("um cliente com aniversário nesta semana");
  return parts.join(", ") + ".";
}
