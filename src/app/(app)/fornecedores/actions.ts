"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { and, eq } from "drizzle-orm";
import { db, schema } from "@/db";
import { requireSession } from "@/server/auth";
import { supplierSchema } from "@/lib/stock";
import { formToObject, zodErrors, type FormState } from "@/lib/validators";
import { isUuid } from "@/lib/ids";
import { can } from "@/lib/permissions";

const t = schema.suppliers;

export async function saveSupplier(id: string | null, _prev: FormState, form: FormData): Promise<FormState> {
  const session = await requireSession();
  const values = formToObject(form);
  if (!can(session, "compras")) return { message: "Seu acesso não permite cadastrar fornecedores.", values };
  const parsed = supplierSchema.safeParse(values);
  if (!parsed.success) return { errors: zodErrors(parsed.error), values };
  if (id) {
    if (!isUuid(id)) return { message: "Fornecedor não encontrado", values };
    const updated = await db
      .update(t)
      .set(parsed.data)
      .where(and(eq(t.id, id), eq(t.companyId, session.companyId)))
      .returning({ id: t.id });
    if (!updated.length) return { message: "Fornecedor não encontrado", values };
  } else {
    await db.insert(t).values({ ...parsed.data, companyId: session.companyId });
  }
  revalidatePath("/fornecedores");
  redirect("/fornecedores");
}

/** Apaga o fornecedor; as compras dele ficam, só sem o vínculo. */
export async function deleteSupplier(id: string) {
  const session = await requireSession();
  if (can(session, "compras") && isUuid(id)) {
    await db.delete(t).where(and(eq(t.id, id), eq(t.companyId, session.companyId)));
  }
  revalidatePath("/fornecedores");
  redirect("/fornecedores");
}
