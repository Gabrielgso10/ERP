import { Qty } from "@/components/quantity";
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
  return <Qty signed value={value} unit={unit} className={n > 0 ? "text-success-700" : n < 0 ? "text-red-600" : ""} />;
}
