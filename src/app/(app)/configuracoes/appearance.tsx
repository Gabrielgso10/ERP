"use client";

import { useRef, useState, useTransition } from "react";
import { Check, ImagePlus } from "lucide-react";
import { CompanyLogo } from "@/components/company-logo";
import { askConfirm } from "@/components/confirm";
import { prepareLogo } from "@/components/logo-image";
import { Button, Card, FormMessage, cx } from "@/components/ui";
import { THEMES, type Theme } from "@/lib/themes";
import type { FormState } from "@/lib/validators";
import { removeLogoAction, saveLogoAction, setThemeAction } from "./aparencia-actions";

export function LogoForm({ version, name }: { version: string | null; name: string }) {
  const inputRef = useRef<HTMLInputElement>(null);
  const [state, setState] = useState<FormState>({});
  const [pending, start] = useTransition();

  function send(file: File | undefined) {
    if (!file) return;
    setState({});
    start(async () => {
      let logo: Blob;
      try {
        logo = await prepareLogo(file);
      } catch {
        return setState({ message: "Não deu para abrir esse arquivo. Use uma imagem PNG, JPG, WebP ou SVG." });
      }
      const form = new FormData();
      form.set("logo", logo, "logo.png");
      setState(await saveLogoAction(form));
    });
  }

  return (
    <Card>
      <div className="flex flex-wrap items-center gap-5">
        <button
          type="button"
          disabled={pending}
          onClick={() => inputRef.current?.click()}
          onDragOver={(e) => e.preventDefault()}
          onDrop={(e) => {
            e.preventDefault();
            if (!pending) send(e.dataTransfer.files[0]);
          }}
          aria-label={version ? "Trocar a logo" : "Escolher a logo"}
          className={cx(
            "grid h-28 w-48 shrink-0 place-items-center rounded-lg border bg-white hover:border-emerald-500",
            version ? "border-slate-200" : "border-dashed border-slate-300 text-slate-400 hover:bg-emerald-50",
            pending && "opacity-60",
          )}
        >
          {version ? (
            <CompanyLogo key={version} version={version} name={name} className="h-24 w-44 animate-fade" />
          ) : (
            <ImagePlus className="size-8" aria-hidden />
          )}
        </button>
        <div className="min-w-0 flex-1 basis-60">
          <h3 className="font-semibold">Logo da empresa</h3>
          <p className="mt-1 mb-3 text-sm text-slate-500">
            Aparece no menu de todas as telas, na tela de entrada dos aparelhos da equipe e no cupom. Pode enviar em qualquer tamanho: o
            sistema recorta as sobras e reduz.
          </p>
          <div className="flex flex-wrap gap-2">
            <Button type="button" disabled={pending} onClick={() => inputRef.current?.click()}>
              {pending ? "Salvando..." : version ? "Trocar logo" : "Enviar logo"}
            </Button>
            {version && (
              <Button
                type="button"
                variant="secondary"
                disabled={pending}
                onClick={async () => {
                  if (!(await askConfirm({ message: "Remover a logo da empresa?", confirmLabel: "Remover logo", danger: true }))) return;
                  start(async () => setState(await removeLogoAction()));
                }}
              >
                Remover
              </Button>
            )}
          </div>
        </div>
      </div>
      <input
        ref={inputRef}
        type="file"
        name="logo"
        accept="image/png,image/jpeg,image/webp,image/svg+xml"
        aria-label="Arquivo da logo"
        className="hidden"
        onChange={(e) => {
          send(e.target.files?.[0]);
          e.target.value = ""; // permite escolher o mesmo arquivo de novo
        }}
      />
      {state.message && (
        <div className="mt-4">
          <FormMessage message={state.message} ok={state.ok} />
        </div>
      )}
    </Card>
  );
}

/** Miniatura do sistema, desenhada com as cores do próprio tema. */
function ThemePreview() {
  return (
    <span aria-hidden className="flex h-20 overflow-hidden rounded-md border border-slate-200 bg-slate-50">
      <span className="flex w-1/4 flex-col gap-1.5 bg-emerald-950 p-2">
        <span className="h-1.5 rounded-full bg-honey" />
        <span className="h-1.5 rounded-full bg-white/40" />
        <span className="h-1.5 rounded-full bg-white/20" />
      </span>
      <span className="flex flex-1 flex-col justify-between p-2">
        <span className="flex items-center justify-between">
          <span className="h-2 w-1/3 rounded-full bg-slate-800" />
          <span className="h-3 w-1/4 rounded bg-emerald-600" />
        </span>
        <span className="flex h-9 items-end gap-1 rounded bg-white p-1.5">
          {[45, 70, 55, 100, 80].map((h) => (
            <span key={h} className="flex-1 rounded-t-sm bg-emerald-400 last:bg-emerald-600" style={{ height: `${h}%` }} />
          ))}
        </span>
      </span>
    </span>
  );
}

export function ThemePicker({ current }: { current: Theme }) {
  const [theme, setTheme] = useState(current);
  const [state, setState] = useState<FormState>({});
  const [pending, start] = useTransition();

  function show(next: Theme) {
    setTheme(next);
    // Aplica na hora na tela toda; o servidor confirma em seguida.
    document.querySelector("[data-app-theme]")?.setAttribute("data-theme", next);
  }

  function pick(next: Theme) {
    if (next === theme || pending) return;
    const before = theme;
    show(next);
    start(async () => {
      try {
        const res = await setThemeAction(next);
        if (!res.ok) show(before);
        setState(res);
      } catch {
        show(before);
        setState({ message: "Não foi possível salvar o tema. Tente de novo." });
      }
    });
  }

  return (
    <fieldset>
      <legend className="font-semibold">Cores</legend>
      <p className="mt-1 mb-3 text-sm text-slate-500">Muda para toda a equipe assim que você escolhe.</p>
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
        {THEMES.map((t) => {
          const on = theme === t.value;
          return (
            <label
              key={t.value}
              data-theme={t.value}
              className={cx(
                "cursor-pointer rounded-lg border bg-white p-3 text-sm shadow-sm transition duration-200 hover:-translate-y-0.5 hover:shadow-md has-focus-visible:ring-4 has-focus-visible:ring-emerald-600/30",
                on ? "border-emerald-600 ring-2 ring-emerald-600/25" : "border-slate-200 hover:border-emerald-400",
              )}
            >
              <input type="radio" name="theme" value={t.value} checked={on} onChange={() => pick(t.value)} className="sr-only" />
              <ThemePreview />
              <span className="mt-2 flex items-center justify-between font-medium text-slate-900">
                {t.label}
                {on && (
                  <span className="grid size-5 animate-pop place-items-center rounded-full bg-emerald-600 text-white">
                    <Check className="size-3" strokeWidth={3} aria-hidden />
                  </span>
                )}
              </span>
            </label>
          );
        })}
      </div>
      {state.message && (
        <div className="mt-3">
          <FormMessage message={state.message} ok={state.ok} />
        </div>
      )}
    </fieldset>
  );
}
