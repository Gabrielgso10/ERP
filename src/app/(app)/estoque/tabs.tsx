import { Tabs } from "@/components/period-filter";

export function StockTabs({ active }: { active: "posicao" | "movimentacoes" | "inventario" }) {
  return (
    <Tabs
      active={active}
      items={[
        { key: "posicao", href: "/estoque", label: "Posição do estoque" },
        { key: "movimentacoes", href: "/estoque/movimentacoes", label: "Movimentações" },
        { key: "inventario", href: "/estoque/inventario", label: "Inventário (contagem)" },
      ]}
    />
  );
}

/** Quantidade com sinal e cor: entrada verde, saída vermelha. */
export function SignedQty({ value, unit }: { value: string; unit: string }) {
  const n = Number(value);
  const txt = `${n > 0 ? "+" : ""}${n.toLocaleString("pt-BR", { maximumFractionDigits: 3 })} ${unit}`;
  return <span className={n > 0 ? "text-emerald-700" : n < 0 ? "text-red-600" : ""}>{txt}</span>;
}
