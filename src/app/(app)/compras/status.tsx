import type { PurchaseStatus } from "@/db/schema";

export const PURCHASE_STATUS_LABEL: Record<PurchaseStatus, string> = {
  aberto: "Aguardando entrega",
  recebido: "Recebida",
  cancelado: "Cancelada",
};

export function PurchaseStatusPill({ status }: { status: PurchaseStatus }) {
  const styles = {
    aberto: "bg-amber-100 text-amber-900",
    recebido: "bg-emerald-100 text-emerald-800",
    cancelado: "bg-slate-100 text-slate-600",
  } as const;
  return <span className={`rounded-full px-2 py-0.5 text-xs font-medium whitespace-nowrap ${styles[status]}`}>{PURCHASE_STATUS_LABEL[status]}</span>;
}
