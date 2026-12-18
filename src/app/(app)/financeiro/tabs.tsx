import { Tabs } from "@/components/period-filter";

export function FinanceTabs({ active }: { active: "receber" | "pagar" | "fluxo" }) {
  return (
    <Tabs
      active={active}
      items={[
        { key: "receber", href: "/financeiro?tipo=receber", label: "Contas a receber" },
        { key: "pagar", href: "/financeiro?tipo=pagar", label: "Contas a pagar" },
        { key: "fluxo", href: "/financeiro/fluxo", label: "Fluxo de caixa" },
      ]}
    />
  );
}

export function StatusPill({ status }: { status: "aberta" | "vence_hoje" | "atrasada" | "paga" }) {
  const styles = {
    aberta: "bg-slate-100 text-slate-700",
    vence_hoje: "bg-amber-100 text-amber-900",
    atrasada: "bg-red-50 text-red-700",
    paga: "bg-emerald-100 text-emerald-800",
  } as const;
  const labels = { aberta: "Em aberto", vence_hoje: "Vence hoje", atrasada: "Atrasada", paga: "Paga" } as const;
  return <span className={`rounded-full px-2 py-0.5 text-xs font-medium ${styles[status]}`}>{labels[status]}</span>;
}
