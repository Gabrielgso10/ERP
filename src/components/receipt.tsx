import { formatMoney } from "@/lib/format";
import { cx } from "./ui";

export type ReceiptLine = { label: string; cents: number };

/**
 * Cupom ilustrativo da página inicial e do login: sai da "impressora" linha por linha.
 * É decorativo (os valores são de exemplo), por isso fica fora da leitura de tela.
 */
export function SampleReceipt({ title, lines, className }: { title: string; lines: ReceiptLine[]; className?: string }) {
  const total = lines.reduce((s, l) => s + l.cents, 0);
  return (
    <div aria-hidden className={cx("drop-shadow-2xl", className)}>
      <div className="mx-[-14px] h-3 rounded-full bg-slate-950/70 shadow-inner" />
      <div className="-mt-1.5 animate-print">
        <div className="receipt-edge bg-white px-6 pt-6 text-sm text-slate-700 tabular-nums">
          <p className="font-display text-lg font-bold text-slate-900">{title}</p>
          <p className="text-xs text-slate-500">Exemplo de venda</p>
          <ul className="mt-4 space-y-2 border-y border-dashed border-slate-300 py-3">
            {lines.map((l, i) => (
              <li key={l.label} className="flex animate-rise justify-between gap-6" style={{ animationDelay: `${450 + i * 130}ms` }}>
                <span>{l.label}</span>
                <span>{formatMoney(l.cents)}</span>
              </li>
            ))}
          </ul>
          <p
            className="mt-3 flex animate-rise items-baseline justify-between font-display text-2xl font-bold text-slate-900"
            style={{ animationDelay: `${500 + lines.length * 130}ms` }}
          >
            <span className="text-base">Total</span>
            {formatMoney(total)}
          </p>
          <p
            className="mt-3 inline-flex animate-pop rounded-full bg-emerald-100 px-3 py-1 text-xs font-semibold text-emerald-800"
            style={{ animationDelay: `${700 + lines.length * 130}ms` }}
          >
            Pago no Pix
          </p>
        </div>
      </div>
    </div>
  );
}
