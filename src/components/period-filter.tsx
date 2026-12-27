import Link from "next/link";
import type { ReactNode } from "react";
import { PERIOD_PRESETS, type PeriodPreset } from "@/lib/finance";
import { cx, Input } from "./ui";

/**
 * Filtro de período por atalhos (hoje, este mês...) ou datas livres.
 * `keep` mantém outros parâmetros da URL (ex.: ?por=produto).
 */
export function PeriodFilter({
  basePath,
  from,
  to,
  preset,
  keep = {},
  children,
}: {
  basePath: string;
  from: string;
  to: string;
  preset: PeriodPreset | null;
  keep?: Record<string, string | undefined>;
  children?: ReactNode;
}) {
  const kept = Object.entries(keep).filter((e): e is [string, string] => !!e[1]);
  const href = (periodo: string) => `${basePath}?${new URLSearchParams([...kept, ["periodo", periodo]])}`;
  return (
    <div className="mb-4 space-y-2">
      <div className="flex flex-wrap gap-1">
        {PERIOD_PRESETS.map((p) => (
          <Link
            key={p.value}
            href={href(p.value)}
            className={cx(
              "tap rounded-full border px-3 py-1 text-sm active:scale-95",
              preset === p.value ? "border-emerald-700 bg-emerald-700 font-medium text-white shadow-sm" : "border-slate-300 bg-white text-slate-700 hover:border-slate-400 hover:bg-slate-50",
            )}
          >
            {p.label}
          </Link>
        ))}
      </div>
      <form className="flex flex-wrap items-end gap-2" action={basePath}>
        {kept.map(([k, v]) => (
          <input key={k} type="hidden" name={k} value={v} />
        ))}
        <label className="flex flex-col gap-1 text-sm">
          <span className="text-slate-600">De</span>
          <Input type="date" name="de" defaultValue={from} />
        </label>
        <label className="flex flex-col gap-1 text-sm">
          <span className="text-slate-600">Até</span>
          <Input type="date" name="ate" defaultValue={to} />
        </label>
        {children}
        <button className="btn-secondary">Filtrar</button>
      </form>
    </div>
  );
}

/** Abas simples por link. */
export function Tabs({ items, active }: { items: { href: string; label: string; key: string }[]; active: string }) {
  return (
    <div className="mb-4 flex gap-1 overflow-x-auto border-b border-slate-200">
      {items.map((t) => (
        <Link
          key={t.key}
          href={t.href}
          className={cx(
            "tap -mb-px border-b-2 px-2 py-2 sm:px-4 text-sm whitespace-nowrap",
            active === t.key ? "border-emerald-600 font-semibold text-emerald-800" : "border-transparent text-slate-600 hover:border-slate-300 hover:text-slate-900",
          )}
        >
          {t.label}
        </Link>
      ))}
    </div>
  );
}

/** Barras horizontais simples (sem biblioteca de gráfico). */
export function BarList({ rows, format }: { rows: { label: string; value: number; hint?: string }[]; format: (v: number) => string }) {
  const max = Math.max(1, ...rows.map((r) => r.value));
  return (
    <ul className="space-y-2 text-sm">
      {rows.map((r, i) => (
        <li key={i}>
          <div className="flex justify-between gap-2">
            <span className="truncate text-slate-700">{r.label}</span>
            <span className="shrink-0 font-medium tabular-nums text-slate-900">
              {format(r.value)}
              {r.hint && <span className="ml-1 font-normal text-slate-500">{r.hint}</span>}
            </span>
          </div>
          <div className="mt-1 h-2 rounded-full bg-slate-100">
            <div
              className="h-2 origin-left animate-grow-x rounded-full bg-emerald-500"
              style={{ width: `${Math.max(1, (r.value / max) * 100)}%`, animationDelay: `${150 + i * 50}ms` }}
            />
          </div>
        </li>
      ))}
    </ul>
  );
}
