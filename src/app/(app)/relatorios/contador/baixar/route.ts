import type { NextRequest } from "next/server";
import { resolveMonth } from "@/lib/accountant";
import { can } from "@/lib/permissions";
import { buildAccountantFile, loadAccountantMonth } from "@/server/accountant";
import { getActiveSession } from "@/server/auth";

/** Baixa o arquivo do mês para o contador: a planilha ou o ZIP com a planilha e os XMLs das notas. */
export async function GET(request: NextRequest) {
  const session = await getActiveSession();
  if (!session || !can(session, "relatorios") || !can(session, "notas")) return new Response("Não autorizado", { status: 403 });
  const period = resolveMonth(request.nextUrl.searchParams.get("mes") ?? undefined);
  if (!period) return new Response("Mês inválido", { status: 400 });
  const data = await loadAccountantMonth(session.companyId, period, { receivables: can(session, "financeiro") });
  const file = await buildAccountantFile(session.companyId, data);
  return new Response(new Uint8Array(file.body), {
    headers: {
      "Content-Type": file.type,
      "Content-Disposition": `attachment; filename="${file.name}"`,
      "Cache-Control": "private, no-store",
    },
  });
}
