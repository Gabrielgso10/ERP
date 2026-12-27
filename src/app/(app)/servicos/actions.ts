"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { and, eq } from "drizzle-orm";
import { db, schema } from "@/db";
import { requireSession } from "@/server/auth";
import { formToObject, serviceSchema, zodErrors, type FormState } from "@/lib/validators";
import { isUuid } from "@/lib/ids";
import { can } from "@/lib/permissions";

const t = schema.services;

export async function saveService(id: string | null, _prev: FormState, form: FormData): Promise<FormState> {
  const session = await requireSession();
  if (!can(session, "servicos")) return { message: "Seu acesso não permite cadastrar ou alterar serviços.", values: formToObject(form) };
  const parsed = serviceSchema.safeParse(formToObject(form));
  if (!parsed.success) return { errors: zodErrors(parsed.error), values: formToObject(form) };
  const { price, ...rest } = parsed.data;
  const values = { ...rest, priceCents: price };

  if (id) {
    if (!isUuid(id)) return { message: "Serviço não encontrado", values: formToObject(form) };
    const updated = await db
      .update(t)
      .set(values)
      .where(and(eq(t.id, id), eq(t.companyId, session.companyId)))
      .returning({ id: t.id });
    if (updated.length === 0) return { message: "Serviço não encontrado", values: formToObject(form) };
  } else {
    await db.insert(t).values({ ...values, companyId: session.companyId });
  }
  revalidatePath("/servicos");
  redirect("/servicos");
}

export async function deleteService(id: string) {
  const session = await requireSession();
  if (can(session, "servicos") && can(session, "excluir") && isUuid(id)) {
    await db.delete(t).where(and(eq(t.id, id), eq(t.companyId, session.companyId)));
  }
  revalidatePath("/servicos");
  redirect("/servicos");
}
