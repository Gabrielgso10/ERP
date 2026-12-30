"use server";

import { revalidatePath } from "next/cache";
import { and, eq } from "drizzle-orm";
import { db, schema } from "@/db";
import { requireSession } from "@/server/auth";
import { requireModule } from "@/server/modules";
import { applyStockMove, setStockTo, StockError } from "@/server/stock";
import { adjustSchema } from "@/lib/stock";
import { parseQuantity } from "@/lib/format";
import { formToObject, zodErrors, type FormState } from "@/lib/validators";
import { isUuid } from "@/lib/ids";
import { can } from "@/lib/permissions";

function refresh() {
  revalidatePath("/estoque", "layout");
  revalidatePath("/produtos", "layout");
  revalidatePath("/painel");
}

/** Ajuste manual com motivo (perda, uso interno ou correção). */
export async function adjustStockAction(productId: string, _prev: FormState, form: FormData): Promise<FormState> {
  const session = await requireSession();
  const values = formToObject(form);
  if (!can(session, "estoque")) return { message: "Seu acesso não permite ajustar o estoque.", values };
  if (!isUuid(productId)) return { message: "Produto não encontrado.", values };
  const parsed = adjustSchema.safeParse(values);
  if (!parsed.success) return { errors: zodErrors(parsed.error), values };
  try {
    await db.transaction((tx) =>
      applyStockMove(tx, {
        companyId: session.companyId,
        productId,
        quantity: parsed.data.signed,
        reason: parsed.data.reason,
        userId: session.userId,
        notes: parsed.data.notes,
      }),
    );
  } catch (err) {
    if (err instanceof StockError) return { message: err.message, values };
    throw err;
  }
  refresh();
  return { ok: true, message: "Estoque ajustado." };
}

/**
 * Inventário: cada campo "count_<id>" preenchido vira o novo saldo do produto.
 * Campo em branco = produto não contado (não mexe).
 */
export async function inventoryAction(_prev: FormState, form: FormData): Promise<FormState> {
  const session = await requireSession();
  if (!can(session, "estoque")) return { message: "Seu acesso não permite lançar inventário." };
  const values = formToObject(form);
  const notes = values.notes?.trim() || null;
  const counts: { id: string; qty: string }[] = [];
  const errors: Record<string, string> = {};
  for (const [k, v] of Object.entries(values)) {
    if (!k.startsWith("count_") || v.trim() === "") continue;
    const id = k.slice(6);
    const q = parseQuantity(v);
    if (!isUuid(id) || q == null || Number(q) < 0) errors[k] = "Quantidade inválida";
    else counts.push({ id, qty: q });
  }
  if (Object.keys(errors).length) return { errors, values, message: "Corrija as quantidades marcadas." };
  if (!counts.length) return { message: "Preencha a quantidade contada de pelo menos um produto.", values };

  let changed = 0;
  let counted = 0;
  await db.transaction(async (tx) => {
    const own = await tx
      .select({ id: schema.products.id })
      .from(schema.products)
      .where(and(eq(schema.products.companyId, session.companyId)));
    const ids = new Set(own.map((o) => o.id));
    for (const c of counts) {
      if (!ids.has(c.id)) continue;
      counted++;
      const delta = await setStockTo(tx, session.companyId, c.id, c.qty, session.userId, notes ? `Inventário: ${notes}` : null);
      if (delta) changed++;
    }
  });
  if (!counted) return { message: "Produto não encontrado.", values };
  refresh();
  // Produto excluído por outra pessoa durante a contagem: o resto é salvo, mas quem contou precisa saber.
  const missing = counts.length - counted;
  return {
    ok: true,
    message: `Inventário salvo: ${counted} produto(s) contado(s), ${changed} com diferença ajustada.${missing ? ` Atenção: ${missing} produto(s) não encontrado(s) ficaram de fora.` : ""} Veja em Movimentações.`,
  };
}

export async function setIdleDays(_prev: FormState, form: FormData): Promise<FormState> {
  const { session } = await requireModule("produtos", "estoque");
  if (!can(session, "configuracoes")) return { message: "Seu acesso não permite alterar o prazo da empresa." };
  const raw = form.get("days");
  if (typeof raw !== "string" || !/^[1-9]\d{0,4}$/.test(raw) || Number(raw) > 36500) {
    return { message: "Use um número inteiro de 1 a 36.500 dias." };
  }
  await db.update(schema.companies).set({ idleStockDays: Number(raw) }).where(eq(schema.companies.id, session.companyId));
  revalidatePath("/estoque");
  revalidatePath("/painel");
  return { ok: true, message: "Prazo da empresa atualizado." };
}
