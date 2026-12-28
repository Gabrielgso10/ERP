"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { requireAgenda } from "@/server/agenda-guard";
import { deleteScheduleBlock, saveScheduleBlock } from "@/server/schedule-blocks";
import { formToObject, zodErrors, type FormState } from "@/lib/validators";
import { scheduleBlockInputSchema } from "@/lib/schedule-blocks";
import { formatDateTime } from "@/lib/format";
import { isUuid } from "@/lib/ids";

/** Quantos clientes a tela lista; o total aparece sempre. */
const SHOWN = 30;

export type BlockFormState = FormState & {
  conflicts?: { again: boolean; total: number; keys: string[]; shown: { id: string; text: string }[] };
};

export async function saveScheduleBlockAction(id: string | null, _prev: BlockFormState, form: FormData): Promise<BlockFormState> {
  const { session } = await requireAgenda();
  const values = formToObject(form);
  const parsed = scheduleBlockInputSchema.safeParse(values);
  if (!parsed.success) return { errors: zodErrors(parsed.error) };
  if (id && !isUuid(id)) return { message: "Folga não encontrada" };

  // O que a tela já mostrou. Quem foi marcado ou mudou de horário depois disso volta para ser confirmado.
  const seen = (values.seen ?? "").split(",").filter((k) => /^[0-9a-f]{32}$/.test(k));
  const result = await saveScheduleBlock(session, id, parsed.data, seen);
  if (result.status === "not_found") return { message: "Folga não encontrada" };
  if (result.status === "professional_not_found") return { errors: { professionalId: "Profissional não encontrado" } };
  if (result.status === "conflicts") {
    return {
      conflicts: {
        again: seen.length > 0,
        total: result.appointments.length,
        keys: result.keys,
        shown: result.appointments
          .slice(0, SHOWN)
          .map((x) => ({ id: x.id, text: `${formatDateTime(x.startsAt)} · ${x.customerName} com ${x.professionalName}` })),
      },
    };
  }
  revalidatePath("/agenda", "layout");
  redirect("/agenda/folgas");
}

export async function deleteScheduleBlockAction(id: string) {
  const { session } = await requireAgenda();
  if (isUuid(id)) await deleteScheduleBlock(session.companyId, id);
  revalidatePath("/agenda", "layout");
  redirect("/agenda/folgas");
}
