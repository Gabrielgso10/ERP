import { and, eq } from "drizzle-orm";
import { db, schema } from "@/db";
import { getActiveSession } from "@/server/auth";
import { canReachSale } from "@/server/sales";
import { originalNfce } from "@/lib/fiscal/original";
import { xmlDoCancelamento } from "@/lib/fiscal/evento-cancelamento";
import { nomeArquivoXml } from "@/lib/fiscal/xml-autorizado";
import { isUuid } from "@/lib/ids";

/** Download do XML autorizado (ou do JSON montado, em simulação/rejeição). Com ?evento=cancelamento, o do cancelamento. */
export async function GET(req: Request, ctx: { params: Promise<{ id: string }> }) {
  const session = await getActiveSession();
  if (!session) return new Response("Não autorizado", { status: 401 });
  const { id } = await ctx.params;
  if (!isUuid(id) || !(await canReachSale(session, { docId: id }))) return new Response("Não encontrado", { status: 404 });
  const d = schema.fiscalDocuments;
  const [doc] = await db
    .select()
    .from(d)
    .where(and(eq(d.id, id), eq(d.companyId, session.companyId)))
    .limit(1);
  if (!doc) return new Response("Não encontrado", { status: 404 });
  const base = `${doc.kind}-${doc.series}-${doc.number}${doc.environment === "producao" ? "" : "-" + doc.environment}`;
  const xmlHeaders = (name: string) => ({
    "Cache-Control": "private, no-store",
    "Content-Type": "application/xml; charset=utf-8",
    "Content-Disposition": `attachment; filename="${name}"`,
  });
  if (new URL(req.url).searchParams.get("evento") === "cancelamento") {
    const event = doc.status === "cancelado" ? xmlDoCancelamento(doc.cancelEvent) : null;
    if (!event) return new Response("Não encontrado", { status: 404 });
    return new Response(event, { headers: xmlHeaders(`${doc.accessKey ?? base}-cancelamento.xml`) });
  }
  if (doc.xml) {
    return new Response(doc.xml, { headers: xmlHeaders(nomeArquivoXml(doc, doc.accessKey ?? base)) });
  }
  return new Response(JSON.stringify(originalNfce(doc.payload) ?? doc.payload, null, 2), {
    headers: {
      "Cache-Control": "private, no-store",
      "Content-Type": "application/json; charset=utf-8",
      "Content-Disposition": `attachment; filename="${base}.json"`,
    },
  });
}
