import { getSession } from "@/server/auth";
import { searchCustomers } from "@/server/customers";
import { searchProducts } from "@/server/products";
import { can, canSeeAllProducts } from "@/lib/permissions";
import type { LookupKind, LookupOption } from "@/components/combobox";

const json = (data: unknown, status = 200) => Response.json(data, { status, headers: { "Cache-Control": "private, no-store" } });

/**
 * Opções dos campos de busca (cliente, produto): devolve só as que combinam com `?q=`, em vez de a tela
 * carregar o cadastro inteiro. Cada tipo exige a mesma permissão das telas que usam o campo.
 */
export async function GET(req: Request, ctx: { params: Promise<{ tipo: string }> }) {
  const session = await getSession();
  if (!session || session.mustChangePassword) return json({ error: "Não autorizado" }, 401);
  const tipo = (await ctx.params).tipo as LookupKind;
  const q = (new URL(req.url).searchParams.get("q") ?? "").slice(0, 100);

  if (tipo === "clientes") {
    const contact = can(session, "clientes") || can(session, "agenda");
    if (!contact && !can(session, "vender") && !can(session, "financeiro")) return json({ error: "Sem acesso" }, 403);
    const rows = await searchCustomers(session.companyId, q, contact);
    // O PDV e o financeiro só precisam do nome; telefone fica para quem atende.
    return json(rows.map((r): LookupOption => ({ id: r.id, name: r.name, ...(contact ? { phone: r.phone } : {}) })));
  }
  if (tipo === "produtos") {
    if (!can(session, "consulta")) return json({ error: "Sem acesso" }, 403);
    return json(await searchProducts(session.companyId, q, !canSeeAllProducts(session)));
  }
  return json({ error: "Não encontrado" }, 404);
}
