import type { NextRequest } from "next/server";
import { getActiveSession } from "@/server/auth";
import { can } from "@/lib/permissions";
import { buildReport, REPORT_VIEWS, type ReportView } from "@/server/report-tables";
import { centsToCsv, resolvePeriod, toCsv } from "@/lib/finance";

/** Baixa o relatório em CSV (abre no Excel/Google Planilhas). */
export async function GET(request: NextRequest) {
  const session = await getActiveSession();
  if (!session || !can(session, "relatorios")) return new Response("Não autorizado", { status: 403 });
  const sp = Object.fromEntries(request.nextUrl.searchParams);
  const view = (REPORT_VIEWS.find((v) => v.value === sp.por)?.value ?? "dia") as ReportView;
  const { from, to } = resolvePeriod(sp, "mes");
  const table = await buildReport(session.companyId, view, from, to);
  const csv = toCsv(
    table.columns.map((c) => c.label),
    table.rows.map((r) =>
      table.columns.map((c, j) => {
        const v = r[j];
        if (c.kind === "money") return centsToCsv(Number(v));
        if (c.kind === "qty" || c.kind === "percent") return Number(v).toFixed(c.kind === "qty" ? 3 : 1).replace(".", ",");
        return v;
      }),
    ),
  );
  return new Response(csv, {
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="faturamento-${view}-${from}-a-${to}.csv"`,
      "Cache-Control": "no-store",
    },
  });
}
