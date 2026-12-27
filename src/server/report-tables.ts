import "server-only";
import { formatDate } from "@/lib/finance";
import { paymentLabel } from "@/lib/sales";
import { revenueByDay, revenueByItem, revenueByPayment, revenueByProfessional } from "./reports";

/** Tabelas dos relatórios: a mesma montagem serve para a tela e para o CSV. */

export const REPORT_VIEWS = [
  { value: "dia", label: "Por dia" },
  { value: "produto", label: "Por produto" },
  { value: "servico", label: "Por serviço" },
  { value: "profissional", label: "Por profissional" },
  { value: "pagamento", label: "Por forma de pagamento" },
] as const;
export type ReportView = (typeof REPORT_VIEWS)[number]["value"];

export type ColumnKind = "text" | "money" | "qty" | "int" | "percent";
export type ReportTable = {
  columns: { label: string; kind: ColumnKind }[];
  rows: (string | number)[][];
  /** Índice da coluna de valor usada no gráfico de barras e no % do total. */
  valueCol: number;
  commissions?: { recorded: number; estimated: number };
  ranking?: { label: string; value: number }[];
};

function withShare(rows: (string | number)[][], valueCol: number) {
  const total = rows.reduce((acc, r) => acc + Number(r[valueCol]), 0);
  return rows.map((r) => [...r, total ? (Number(r[valueCol]) / total) * 100 : 0]);
}

export async function buildReport(companyId: string, view: ReportView, from: string, to: string): Promise<ReportTable> {
  switch (view) {
    case "dia": {
      const rows = await revenueByDay(companyId, from, to);
      return {
        columns: [
          { label: "Dia", kind: "text" },
          { label: "Vendas", kind: "int" },
          { label: "Faturamento", kind: "money" },
          { label: "Ticket médio", kind: "money" },
        ],
        rows: rows.map((r) => [formatDate(r.date), r.count, r.totalCents, r.count ? Math.round(r.totalCents / r.count) : 0]),
        valueCol: 2,
      };
    }
    case "produto":
    case "servico": {
      const rows = await revenueByItem(companyId, from, to, view === "produto" ? "product" : "service");
      return {
        columns: [
          { label: view === "produto" ? "Produto" : "Serviço", kind: "text" },
          { label: "Quantidade", kind: "qty" },
          { label: "Vendas", kind: "int" },
          { label: "Faturamento", kind: "money" },
          { label: "% do total", kind: "percent" },
        ],
        rows: withShare(
          rows.map((r) => [r.name, r.quantity, r.sales, r.totalCents]),
          3,
        ),
        valueCol: 3,
      };
    }
    case "profissional": {
      const rows = await revenueByProfessional(companyId, from, to);
      const commissions = { recorded: 0, estimated: 0 };
      const totals = new Map<string | null, { label: string; value: number }>();
      for (const r of rows) {
        commissions[r.estimated ? "estimated" : "recorded"] += r.commissionCents;
        const entry = totals.get(r.professionalId) ?? { label: r.name, value: 0 };
        entry.value += r.totalCents;
        totals.set(r.professionalId, entry);
      }
      return {
        commissions,
        ranking: [...totals.values()].sort((a, b) => b.value - a.value).slice(0, 10),
        columns: [
          { label: "Profissional", kind: "text" },
          { label: "Atendimentos/vendas", kind: "int" },
          { label: "Serviços", kind: "money" },
          { label: "Produtos", kind: "money" },
          { label: "Total", kind: "money" },
          { label: "Ticket médio", kind: "money" },
          { label: "Comissão comprovada", kind: "money" },
          { label: "Comissão estimada", kind: "money" },
          { label: "Origem", kind: "text" },
          { label: "% do total", kind: "percent" },
        ],
        rows: withShare(
          rows.map((r) => [r.name, r.sales, r.servicesCents, r.productsCents, r.totalCents, r.ticketCents,
            r.estimated ? 0 : r.commissionCents, r.estimated ? r.commissionCents : 0,
            r.estimated ? "Legado · estimado pela taxa atual" : "Registrado na venda"]),
          4,
        ),
        valueCol: 4,
      };
    }
    case "pagamento": {
      const rows = await revenueByPayment(companyId, from, to);
      return {
        columns: [
          { label: "Forma de pagamento", kind: "text" },
          { label: "Vendas", kind: "int" },
          { label: "Recebido", kind: "money" },
          { label: "% do total", kind: "percent" },
        ],
        rows: withShare(
          rows.map((r) => [paymentLabel(r.method), r.sales, r.totalCents]),
          2,
        ),
        valueCol: 2,
      };
    }
  }
}
