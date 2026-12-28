"use client";

import { PERMISSIONS, togglePermission, type Permission } from "@/lib/permissions";

const GROUPS = [...new Set(PERMISSIONS.map((p) => p.group))];

/** Todos os acessos do sistema para marcar. Os que quem está cadastrando não tem aparecem travados. */
export function PermissionList({
  legend,
  value,
  allowed,
  onChange,
  error,
}: {
  legend: string;
  value: Permission[];
  allowed: Permission[];
  onChange: (next: Permission[]) => void;
  error?: string;
}) {
  const partial = allowed.length < PERMISSIONS.length;
  return (
    <fieldset className="rounded-lg border border-slate-200 bg-white p-4">
      <legend className="px-1 text-sm font-medium text-slate-700">{legend}</legend>
      {error && <p className="mb-3 text-xs text-red-600">{error}</p>}
      {partial && <p className="mb-3 text-xs text-slate-500">Os itens apagados são acessos que você não tem e por isso não pode dar.</p>}
      <div className="grid gap-x-8 gap-y-5 sm:grid-cols-2">
        {GROUPS.map((g) => (
          <div key={g} role="group" aria-label={g}>
            <p className="mb-2 text-sm font-semibold text-slate-900">{g}</p>
            <div className="space-y-2">
              {PERMISSIONS.filter((p) => p.group === g).map((p) => (
                <label key={p.key} className="flex gap-2 text-sm has-disabled:opacity-50">
                  <input
                    type="checkbox"
                    name="permissions"
                    value={p.key}
                    checked={value.includes(p.key)}
                    disabled={!allowed.includes(p.key)}
                    onChange={(e) => onChange(togglePermission(value, p.key, e.target.checked))}
                    className="mt-0.5 shrink-0"
                  />
                  <span>
                    {p.label}
                    <span className="block text-xs text-slate-500">{p.hint}</span>
                  </span>
                </label>
              ))}
            </div>
          </div>
        ))}
      </div>
    </fieldset>
  );
}
