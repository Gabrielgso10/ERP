"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { and, eq } from "drizzle-orm";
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
    await db.delete(t).where(and(eq(t.id, id), eq(t.companyId, session.companyId)));
  }
  revalidatePath("/clientes");
  redirect("/clientes");
}
