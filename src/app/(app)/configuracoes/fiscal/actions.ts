"use server";

import { revalidatePath } from "next/cache";
import { eq } from "drizzle-orm";
import { db, schema } from "@/db";
import { requireManager } from "@/server/auth";
import { encrypt } from "@/server/fiscal/crypto";
import { readCertificate } from "@/server/fiscal/certificate";
import { fiscalSettingsSchema } from "@/lib/fiscal/settings-schema";
import { formToObject, zodErrors, type FormState } from "@/lib/validators";
import { onlyDigits } from "@/lib/format";

const f = schema.fiscalSettings;

export async function saveFiscalSettings(_prev: FormState, form: FormData): Promise<FormState> {
  const session = await requireManager();
  const values = formToObject(form);
  delete values.csc;
  const parsed = fiscalSettingsSchema.safeParse(formToObject(form));
  if (!parsed.success) return { errors: zodErrors(parsed.error), values };
  const data = parsed.data;
  if (data.environment === "producao" && session.role !== "owner") {
    return { errors: { environment: "Só o dono pode ligar a emissão em produção." }, values };
  }
  const csc = String(form.get("csc") ?? "").trim();
  const row = { ...data, ...(csc ? { cscEnc: encrypt(csc) } : {}) };
  await db
    .insert(f)
    .values({ companyId: session.companyId, ...row })
    .onConflictDoUpdate({ target: f.companyId, set: row });
  revalidatePath("/configuracoes/fiscal");
  return { ok: true, message: "Configuração fiscal salva." };
}

export async function uploadCertificate(_prev: FormState, form: FormData): Promise<FormState> {
  const session = await requireManager();
  const file = form.get("certificate");
  const password = String(form.get("password") ?? "");
  if (!(file instanceof File) || file.size === 0) return { errors: { certificate: "Escolha o arquivo .pfx" } };
  if (file.size > 200_000) return { errors: { certificate: "Arquivo grande demais para um certificado A1" } };
  if (!password) return { errors: { password: "Informe a senha do certificado" } };

  const pfx = Buffer.from(await file.arrayBuffer());
  let info;
  try {
    info = readCertificate(pfx, password);
  } catch (err) {
    return { message: (err as Error).message };
  }
  if (info.validTo < new Date()) return { message: `Este certificado venceu em ${info.validTo.toLocaleDateString("pt-BR")}.` };

  const [current] = await db.select({ cnpj: f.cnpj }).from(f).where(eq(f.companyId, session.companyId)).limit(1);
  const warn =
    info.cnpj && current?.cnpj && onlyDigits(current.cnpj) !== info.cnpj
      ? ` Atenção: o CNPJ do certificado (${info.cnpj}) é diferente do informado na configuração.`
      : "";

  const row = {
    certEnc: encrypt(pfx),
    certPasswordEnc: encrypt(password),
    certSubject: info.subject,
    certValidTo: info.validTo,
  };
  await db
    .insert(f)
    .values({ companyId: session.companyId, ...row, ...(info.cnpj && !current?.cnpj ? { cnpj: info.cnpj } : {}) })
    .onConflictDoUpdate({ target: f.companyId, set: row });
  revalidatePath("/configuracoes/fiscal");
  return { ok: true, message: `Certificado de ${info.subject} salvo. Vale até ${info.validTo.toLocaleDateString("pt-BR")}.${warn}` };
}

export async function removeCertificate() {
  const session = await requireManager();
  await db
    .update(f)
    .set({ certEnc: null, certPasswordEnc: null, certSubject: null, certValidTo: null, environment: "simulacao" })
    .where(eq(f.companyId, session.companyId));
  revalidatePath("/configuracoes/fiscal");
}
