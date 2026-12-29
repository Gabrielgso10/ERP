"use client";

import { useEffect, useRef } from "react";
import { ShoppingBasket, X } from "lucide-react";
import { Card, cx } from "@/components/ui";
import { Qty, QtyInput } from "@/components/quantity";
import { formatMoney, parseQuantity } from "@/lib/format";
import { lineTotalCents } from "@/lib/sales";
import type { CartLine } from "./pos";

/**
 * Colunas da lista larga; o cabeçalho e as linhas usam a mesma medida para ficarem alinhados. Na área estreita
 * (celular) o nome ocupa a linha de cima inteira, e preço, quantidade e total ficam embaixo.
 */
const COLUMNS = "@xl:grid-cols-[1.25rem_minmax(0,1fr)_6.5rem_6rem_5.5rem_1.5rem]";

/**
 * Itens da venda em andamento. No computador a área tem altura fixa e rola por dentro: a lista fica sempre à
 * vista e a grade de produtos embaixo não anda a cada item, o que faria o toque seguinte cair no produto errado.
 */
export function CartItems({
  cart,
  stockOf,
  locked,
  onQty,
  onRemove,
  onDone,
  className,
}: {
  cart: CartLine[];
  stockOf: (line: CartLine) => number | undefined;
  /** Carrinho recuperado em conferência: aparece, mas não pode mudar. */
  locked: boolean;
  onQty: (key: string, qty: string) => void;
  onRemove: (key: string) => void;
  /** Enter na quantidade: volta para a busca. */
  onDone: () => void;
  className?: string;
}) {
  const listRef = useRef<HTMLUListElement>(null);
  const before = useRef(cart);

  // O item que acabou de entrar (ou de mudar) fica à vista. Rola só a lista, nunca a página.
  useEffect(() => {
    const old = new Map(before.current.map((l) => [l.key, l.qty]));
    before.current = cart;
    const i = cart.findLastIndex((l) => old.get(l.key) !== l.qty);
    const list = listRef.current;
    const row = list?.children[i] as HTMLElement | undefined;
    if (!list || !row) return;
    const top = row.offsetTop;
    const bottom = top + row.offsetHeight;
    if (top < list.scrollTop) list.scrollTop = top;
    else if (bottom > list.scrollTop + list.clientHeight) list.scrollTop = bottom - list.clientHeight;
  }, [cart]);

  return (
    <Card id="pdv-itens" className={cx("@container flex scroll-mt-4 flex-col lg:h-[clamp(17rem,44vh,34rem)]", className)}>
      {/* "contents": um fieldset com layout próprio não limita a altura dos filhos, e a lista vazaria da área. */}
      <fieldset disabled={locked} className="contents">
        <div className="mb-2 flex items-baseline justify-between gap-2">
          <h2 className="font-semibold">Itens da venda</h2>
          {cart.length > 0 && (
            <span className="text-sm text-slate-500 tabular-nums">
              {cart.length} {cart.length === 1 ? "item" : "itens"}
            </span>
          )}
        </div>
        {cart.length === 0 ? (
          <div className="flex flex-1 flex-col items-center justify-center gap-2 rounded-md border border-dashed border-slate-300 px-4 py-6 text-center text-sm text-slate-500">
            <ShoppingBasket className="size-6 text-slate-400" aria-hidden />
            Nenhum item. Busque ou clique em um produto/serviço.
          </div>
        ) : (
          <>
            <div aria-hidden className={cx("hidden gap-x-3 border-b border-slate-200 pb-2 text-xs font-medium text-slate-500 @xl:grid", COLUMNS)}>
              <span>Nº</span>
              <span>Item</span>
              <span className="text-right">Preço</span>
              <span className="text-right">Quantidade</span>
              <span className="text-right">Total</span>
              <span />
            </div>
            <ul ref={listRef} className="relative min-h-0 flex-1 divide-y divide-slate-100 text-sm lg:overflow-y-auto">
              {cart.map((l, i) => {
                const parsed = parseQuantity(l.qty);
                const q = Number(parsed ?? 0);
                const stock = l.kind === "product" ? stockOf(l) : undefined;
                return (
                  <li
                    key={l.key}
                    className={cx("grid animate-line grid-cols-[minmax(0,1fr)_6rem_5.5rem] items-center gap-x-3 gap-y-1 py-2", COLUMNS)}
                  >
                    <span aria-hidden className="hidden text-slate-400 tabular-nums @xl:block">
                      {i + 1}
                    </span>
                    <div className="col-span-2 min-w-0 @xl:col-span-1">
                      <p className="line-clamp-2 font-medium text-slate-900" title={l.name}>
                        {l.name}
                      </p>
                      {stock != null && q > stock && (
                        <p className="text-xs text-amber-700">
                          estoque: <Qty value={stock} unit={l.unit} />
                        </p>
                      )}
                    </div>
                    <span className="row-start-2 text-xs text-slate-500 tabular-nums @xl:row-start-auto @xl:text-right @xl:text-sm">
                      {formatMoney(l.priceCents)} / {l.unit}
                    </span>
                    <QtyInput
                      unit={l.unit}
                      aria-label={`Quantidade de ${l.name}`}
                      aria-invalid={parsed == null || q <= 0}
                      value={l.qty}
                      onChange={(e) => onQty(l.key, e.target.value)}
                      onKeyDown={(e) => e.key === "Enter" && onDone()}
                      className="row-start-2 tabular-nums [&_input]:text-right [&_input[aria-invalid=true]]:border-red-400 @xl:row-start-auto"
                    />
                    <span className="row-start-2 text-right font-semibold tabular-nums @xl:row-start-auto">
                      {formatMoney(lineTotalCents(parsed ?? "0", l.priceCents))}
                    </span>
                    <button
                      type="button"
                      aria-label={`Remover ${l.name}`}
                      onClick={() => onRemove(l.key)}
                      className="col-start-3 row-start-1 grid place-items-center justify-self-end rounded-md p-1 text-slate-400 hover:bg-red-50 hover:text-red-600 @xl:col-start-auto @xl:row-start-auto"
                    >
                      <X className="size-4" aria-hidden />
                    </button>
                  </li>
                );
              })}
            </ul>
          </>
        )}
      </fieldset>
    </Card>
  );
}
