"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { requireAgenda } from "@/server/agenda-guard";
import { deleteOrDeactivateProfessional, saveProfessional } from "@/server/agenda";
import { formToObject, zodErrors, type FormState } from "@/lib/validators";
import { parseWeekHours } from "@/lib/agenda";
import { isUuid } from "@/lib/ids";

const professionalSchema = z.object({
  name: z.string().trim().min(2, "Informe o nome"),
  phone: z
    .string()
    .optional()
    .transform((v) => (v ? v.replace(/\D/g, "") || null : null)),
  color: z
    .string()
    .optional()
    .transform((v) => (v && /^#[0-9a-f]{6}$/i.test(v) ? v.toLowerCase() : "#10b981")),
  active: z
    .string()
    .nullable()
    .optional()
    .transform((v) => v === "on"),
});

export async function saveProfessionalAction(id: string | null, _prev: FormState, form: FormData): Promise<FormState> {
  const { session } = await requireAgenda();
  const values = formToObject(form);
  const parsed = professionalSchema.safeParse(values);
  const hours = parseWeekHours(values);
  if (!parsed.success || !hours.ok) {
    return {
      errors: { ...(parsed.success ? {} : zodErrors(parsed.error)), ...(hours.ok ? {} : hours.errors) },
      values,
    };
  }
  if (id && !isUuid(id)) return { message: "Profissional não encontrado", values };
  const saved = await saveProfessional(session.companyId, id, parsed.data, hours.hours);
  if (!saved) return { message: "Profissional não encontrado", values };
  revalidatePath("/profissionais");
  revalidatePath("/agenda", "layout");
  redirect("/profissionais");
}

export async function deleteProfessionalAction(id: string) {
  const { session } = await requireAgenda();
  if (isUuid(id)) await deleteOrDeactivateProfessional(session.companyId, id);
  revalidatePath("/profissionais");
  revalidatePath("/agenda", "layout");
  redirect("/profissionais");
}
