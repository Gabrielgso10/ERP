"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { and, eq, isNotNull, isNull } from "drizzle-orm";
import { db, schema } from "@/db";
import { requireSession } from "@/server/auth";
import { customerSchema, formToObject, zodErrors, type FormState } from "@/lib/validators";
import { isUuid } from "@/lib/ids";
import { can } from "@/lib/permissions";

const t = schema.customers;

export async function saveCustomer(id: string | null, _prev: FormState, form: FormData): Promise<FormState> {
  const session = await requireSession();
  if (!can(session, "clientes")) return { message: "Seu acesso não permite cadastrar ou alterar clientes.", values: formToObject(form) };
  const parsed = customerSchema.safeParse(formToObject(form));
  if (!parsed.success) return { errors: zodErrors(parsed.error), values: formToObject(form) };

  if (id) {
    if (!isUuid(id)) return { message: "Cliente não encontrado", values: formToObject(form) };
    const updated = await db
      .update(t)
      .set(parsed.data)
      .where(and(eq(t.id, id), eq(t.companyId, session.companyId)))
      .returning({ id: t.id });
    if (updated.length === 0) return { message: "Cliente não encontrado", values: formToObject(form) };
  } else {
    await db.insert(t).values({ ...parsed.data, companyId: session.companyId });
  }
  revalidatePath("/clientes");
  redirect("/clientes");
}

export async function deleteCustomer(id: string) {
  const session = await requireSession();
  // Cadastrar e editar não basta para apagar (some com o histórico de compras).
  if (can(session, "clientes") && can(session, "excluir") && isUuid(id)) {
    const owes = await db.transaction(async (tx) => {
      // A trava segura uma venda no crediário que esteja sendo gravada para este cliente.
      await tx.select({ id: t.id }).from(t).where(and(eq(t.id, id), eq(t.companyId, session.companyId))).for("update");
      const f = schema.financeEntries;
      const [debt] = await tx
        .select({ id: f.id })
        .from(f)
        .where(and(eq(f.companyId, session.companyId), eq(f.customerId, id), isNotNull(f.saleId), isNull(f.paidDate)))
        .limit(1);
      if (debt) return true;
      await tx.delete(t).where(and(eq(t.id, id), eq(t.companyId, session.companyId)));
      return false;
    });
    if (owes) redirect(`/clientes/${id}?erro=crediario`);
  }
  revalidatePath("/clientes");
  redirect("/clientes");
}
