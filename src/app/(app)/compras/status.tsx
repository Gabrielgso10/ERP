import type { PurchaseStatus } from "@/db/schema";

export const PURCHASE_STATUS_LABEL: Record<PurchaseStatus, string> = {
  aberto: "Aguardando entrega",
  recebido: "Recebida",
  cancelado: "Cancelada",
};

export function PurchaseStatusPill({ status, received, closed }: { status: PurchaseStatus; received?: boolean; closed?: boolean }) {
  const styles = {
    aberto: "bg-amber-100 text-amber-900",
    recebido: "bg-success-100 text-success-800",
    cancelado: "bg-slate-100 text-slate-600",
  } as const;
  const label = status === "aberto" && received ? "Recebida em parte" : status === "recebido" && closed ? "Saldo encerrado" : PURCHASE_STATUS_LABEL[status];
  return <span className={`rounded-full px-2 py-0.5 text-xs font-medium whitespace-nowrap ${styles[status]}`}>{label}</span>;
}
