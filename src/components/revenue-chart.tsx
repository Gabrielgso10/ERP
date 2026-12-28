"use client";

import { useState } from "react";
import { niceCeil } from "@/lib/chart";
import { formatMoney } from "@/lib/format";
import { cx } from "./ui";

export type DayValue = { date: string; cents: number };

const dayMonth = (iso: string) => `${iso.slice(8)}/${iso.slice(5, 7)}`;
const axisMoney = new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL", maximumFractionDigits: 0 });

/** Faturamento por dia do mês: passe o mouse, toque ou navegue com Tab para ver o valor do dia. */
export function RevenueChart({ days, today }: { days: DayValue[]; today: string }) {
  const [hover, setHover] = useState<number | null>(null);
  const max = niceCeil(Math.max(...days.map((d) => d.cents)));
  const shown = hover == null ? null : days[hover];
  const left = hover == null ? 0 : ((hover + 0.5) / days.length) * 100;

  return (
    <div>
      <div className="flex gap-3">
        <div aria-hidden className="flex h-48 flex-col justify-between text-right text-xs leading-none text-slate-500 tabular-nums">
          {[max, max / 2, 0].map((v) => (
            <span key={v}>{axisMoney.format(v / 100)}</span>
          ))}
        </div>
        <div className="relative my-1.5 h-[calc(12rem-0.75rem)] min-w-0 flex-1" onPointerLeave={() => setHover(null)}>
          <div aria-hidden className="absolute inset-0 flex flex-col justify-between">
            <span className="border-t border-slate-100" />
            <span className="border-t border-slate-100" />
            <span className="border-t border-slate-300" />
          </div>
          <ul className="absolute inset-0 flex" aria-label="Faturamento por dia do mês">
            {days.map((d, i) => (
              <li
                key={d.date}
                tabIndex={0}
                aria-label={`${dayMonth(d.date)}: ${formatMoney(d.cents)}`}
                onPointerEnter={() => setHover(i)}
                onPointerDown={() => setHover(i)}
                onFocus={() => setHover(i)}
                onBlur={() => setHover(null)}
                className="flex h-full min-w-0 flex-1 items-end justify-center px-px outline-none"
              >
                <span
                  className={cx(
                    "w-full max-w-6 origin-bottom animate-grow-y rounded-t-sm transition-colors duration-150",
                    hover === i ? "bg-emerald-800" : d.date === today ? "bg-emerald-600" : "bg-emerald-400",
                  )}
                  style={{ height: `${(d.cents / max) * 100}%`, minHeight: d.cents ? 2 : 0, animationDelay: `${150 + i * 14}ms` }}
                />
              </li>
            ))}
          </ul>
          {shown && (
            <div
              aria-hidden
              className="pointer-events-none absolute -top-2 z-10 -translate-y-full animate-fade rounded-md bg-emerald-950 px-3 py-2 text-xs whitespace-nowrap text-white shadow-md"
              // Perto das bordas o balão acompanha o lado, para não sair do cartão.
              style={{ left: `${left}%`, translate: `-${left}% 0` }}
            >
              <span className="block text-sm font-semibold tabular-nums">{formatMoney(shown.cents)}</span>
              <span className="text-emerald-50/70">{shown.date === today ? "Hoje" : dayMonth(shown.date)}</span>
            </div>
          )}
        </div>
      </div>
      <div aria-hidden className="mt-1 flex justify-between pl-14 text-xs text-slate-500">
        <span>{dayMonth(days[0].date)}</span>
        {days.length > 1 && <span>{dayMonth(days[days.length - 1].date)}</span>}
      </div>
    </div>
  );
}
