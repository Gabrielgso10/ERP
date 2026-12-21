"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { and, eq } from "drizzle-orm";
import { db, schema } from "@/db";
import { requireSession } from "@/server/auth";
import { formToObject, productSchema, zodErrors, type FormState } from "@/lib/validators";
import { isUuid } from "@/lib/ids";
import { isManager } from "@/lib/permissions";
import { applyStockMove } from "@/server/stock";

const t = schema.products;

function isUniqueViolation(err: unknown) {
  const e = err as { code?: string; cause?: { code?: string } };
  return e?.code === "23505" || e?.cause?.code === "23505";
}

export async function saveProduct(id: string | null, _prev: FormState, form: FormData): Promise<FormState> {
  const session = await requireSession();
  if (!isManager(session.role)) return { message: "Só o dono ou o gerente cadastra e altera produtos.", values: formToObject(form) };
  const parsed = productSchema.safeParse(formToObject(form));
  if (!parsed.success) return { errors: zodErrors(parsed.error), values: formToObject(form) };
  const { price, cost, stockQty, ...rest } = parsed.data;
  const values = { ...rest, priceCents: price, costCents: cost };

  try {
    if (id) {
      if (!isUuid(id)) return { message: "Produto não encontrado", values: formToObject(form) };
      // O estoque não muda por aqui: só por venda, compra, produção, ajuste ou inventário (fica no histórico).
      const updated = await db
        .update(t)
        .set(values)
        .where(and(eq(t.id, id), eq(t.companyId, session.companyId)))
        .returning({ id: t.id });
      if (updated.length === 0) return { message: "Produto não encontrado", values: formToObject(form) };
    } else {
      await db.transaction(async (tx) => {
        const [created] = await tx
          .insert(t)
          .values({ ...values, stockQty: "0", companyId: session.companyId })
          .returning({ id: t.id });
        if (Number(stockQty) !== 0) {
          await applyStockMove(tx, {
            companyId: session.companyId,
            productId: created.id,
            quantity: stockQty,
            reason: "estoque_inicial",
            userId: session.userId,
          });
        }
      });
    }
  } catch (err) {
    if (isUniqueViolation(err)) return { errors: { sku: "Já existe um produto com este código" }, values: formToObject(form) };
    throw err;
  }
  revalidatePath("/produtos");
  redirect("/produtos");
}

export async function deleteProduct(id: string) {
  const session = await requireSession();
  if (isManager(session.role) && isUuid(id)) {
    await db.delete(t).where(and(eq(t.id, id), eq(t.companyId, session.companyId)));
  }
  revalidatePath("/produtos");
  redirect("/produtos");
}
