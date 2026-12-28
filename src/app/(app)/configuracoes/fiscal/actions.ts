"use server";

import { revalidatePath } from "next/cache";
import { and, eq, ne } from "drizzle-orm";
import { db, schema } from "@/db";
import { requirePermission, type CurrentSession } from "@/server/auth";
import { encrypt } from "@/server/fiscal/crypto";
import { readCertificate } from "@/server/fiscal/certificate";
import { fiscalSettingsSchema } from "@/lib/fiscal/settings-schema";
import { formToObject, zodErrors, type FormState } from "@/lib/validators";
import { normalizeCnpj } from "@/lib/format";

const f = schema.fiscalSettings;

/**
 * Com a emissão em produção, só o administrador muda a parte fiscal: trocar o certificado ou sair de produção
 * faz a empresa parar de emitir nota com valor. Vai na própria gravação, então vale mesmo se a produção for ligada no meio.
 */
const mayChange = (session: CurrentSession) => (session.role === "owner" ? undefined : ne(f.environment, "producao"));
const PRODUCTION_LOCKED = "A emissão está em produção. Só o administrador pode mudar a configuração fiscal.";

export async function saveFiscalSettings(_prev: FormState, form: FormData): Promise<FormState> {
  const session = await requirePermission("configuracoes");
  const values = formToObject(form);
  delete values.csc;
  const parsed = fiscalSettingsSchema.safeParse(formToObject(form));
  if (!parsed.success) return { errors: zodErrors(parsed.error), values };
  const data = parsed.data;
  if (data.environment === "producao" && session.role !== "owner") {
    return { errors: { environment: "Só o administrador pode ligar a emissão em produção." }, values };
  }
  const csc = String(form.get("csc") ?? "").trim();
  const row = { ...data, ...(csc ? { cscEnc: encrypt(csc) } : {}) };
  const saved = await db
    .insert(f)
    .values({ companyId: session.companyId, ...row })
    .onConflictDoUpdate({ target: f.companyId, set: row, setWhere: mayChange(session) })
    .returning({ id: f.companyId });
  if (!saved.length) return { message: PRODUCTION_LOCKED, values };
  revalidatePath("/configuracoes/fiscal");
  return { ok: true, message: "Configuração fiscal salva." };
}

export async function uploadCertificate(_prev: FormState, form: FormData): Promise<FormState> {
  const session = await requirePermission("configuracoes");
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
    info.cnpj && current?.cnpj && normalizeCnpj(current.cnpj) !== info.cnpj
      ? ` Atenção: o CNPJ do certificado (${info.cnpj}) é diferente do informado na configuração.`
      : "";

  const row = {
    certEnc: encrypt(pfx),
    certPasswordEnc: encrypt(password),
    certSubject: info.subject,
    certValidTo: info.validTo,
  };
  const saved = await db
    .insert(f)
    .values({ companyId: session.companyId, ...row, ...(info.cnpj && !current?.cnpj ? { cnpj: info.cnpj } : {}) })
    .onConflictDoUpdate({ target: f.companyId, set: row, setWhere: mayChange(session) })
    .returning({ id: f.companyId });
  if (!saved.length) return { message: PRODUCTION_LOCKED };
  revalidatePath("/configuracoes/fiscal");
  return { ok: true, message: `Certificado de ${info.subject} salvo. Vale até ${info.validTo.toLocaleDateString("pt-BR")}.${warn}` };
}

export async function removeCertificate() {
  const session = await requirePermission("configuracoes");
  await db
    .update(f)
    .set({ certEnc: null, certPasswordEnc: null, certSubject: null, certValidTo: null, environment: "simulacao" })
    .where(and(eq(f.companyId, session.companyId), mayChange(session)));
  revalidatePath("/configuracoes/fiscal");
}
