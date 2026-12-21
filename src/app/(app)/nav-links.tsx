"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useState, type ReactNode } from "react";
import { cx } from "@/components/ui";

type Group = { group: string; label: string; items: { href: string; label: string }[] };

function isActive(pathname: string, href: string) {
  return pathname === href || pathname.startsWith(href + "/");
}

function Links({ groups, onNavigate }: { groups: Group[]; onNavigate?: () => void }) {
  const pathname = usePathname();
  return (
    <nav className="flex flex-col gap-3 px-2 pb-4" aria-label="Menu principal">
      {groups.map((g) => (
        <div key={g.group}>
          <p className="px-3 pb-1 text-[11px] font-semibold tracking-wide text-slate-400 uppercase">{g.label}</p>
          <div className="flex flex-col gap-0.5">
            {g.items.map((item) => {
              const active = isActive(pathname, item.href);
              return (
                <Link
                  key={item.href}
                  href={item.href}
                  onClick={onNavigate}
                  aria-current={active ? "page" : undefined}
                  className={cx(
                    "rounded-md px-3 py-1 text-sm whitespace-nowrap",
                    active ? "bg-emerald-50 font-medium text-emerald-800" : "text-slate-700 hover:bg-slate-100",
                  )}
                >
                  {item.label}
                </Link>
              );
            })}
          </div>
        </div>
      ))}
    </nav>
  );
}

/**
 * Menu lateral no computador e gaveta no celular (botão ☰ no topo).
 * `header` e `footer` vêm do servidor (nome da empresa, usuário, sair).
 */
export function AppNav({ groups, header, footer }: { groups: Group[]; header: ReactNode; footer: ReactNode }) {
  const [open, setOpen] = useState(false);

  return (
    <>
      {/* Celular: barra no topo */}
      <div className="sticky top-0 z-30 flex items-center justify-between border-b border-slate-200 bg-white px-4 py-3 md:hidden print:hidden">
        {header}
        <button
          type="button"
          onClick={() => setOpen(true)}
          className="rounded-md border border-slate-300 px-3 py-1.5 text-sm text-slate-700"
          aria-label="Abrir menu"
          aria-expanded={open}
        >
          ☰ Menu
        </button>
      </div>
      {open && (
        <div className="fixed inset-0 z-40 md:hidden print:hidden" role="dialog" aria-modal="true">
          <button className="absolute inset-0 bg-slate-900/40" aria-label="Fechar menu" onClick={() => setOpen(false)} />
          <div className="absolute inset-y-0 left-0 flex w-72 max-w-[85%] flex-col overflow-y-auto bg-white shadow-xl">
            <div className="flex items-center justify-between p-4">
              {header}
              <button type="button" onClick={() => setOpen(false)} className="text-slate-500" aria-label="Fechar menu">
                ✕
              </button>
            </div>
            <Links groups={groups} onNavigate={() => setOpen(false)} />
            <div className="mt-auto">{footer}</div>
          </div>
        </div>
      )}
      {/* Computador: menu lateral fixo */}
      {/* Só a lista rola: o rodapé (Minha conta, Sair) fica sempre visível, mesmo em telas baixas. */}
      <aside className="sticky top-0 hidden h-screen w-60 shrink-0 flex-col border-r border-slate-200 bg-white md:flex print:hidden">
        <div className="shrink-0 p-4">{header}</div>
        <div className="min-h-0 flex-1 overflow-y-auto">
          <Links groups={groups} />
        </div>
        <div className="shrink-0">{footer}</div>
      </aside>
    </>
  );
}
