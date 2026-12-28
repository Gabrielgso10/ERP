import "server-only";
import { eq } from "drizzle-orm";
import { db, schema } from "@/db";
import type { FiscalSettings } from "@/db/schema";
import type { FiscalConfig } from "@/lib/fiscal/venda";

const f = schema.fiscalSettings;

export async function getFiscalSettings(companyId: string): Promise<FiscalSettings | null> {
  const [row] = await db.select().from(f).where(eq(f.companyId, companyId)).limit(1);
  return row ?? null;
}

/** Visão sem segredos, usada nas regras puras e nas telas. */
export function toFiscalConfig(s: FiscalSettings): FiscalConfig {
  return {
    environment: s.environment,
    legalName: s.legalName,
    tradeName: s.tradeName,
    cnpj: s.cnpj,
    stateRegistration: s.stateRegistration,
    municipalRegistration: s.municipalRegistration,
    crt: s.crt,
    simplesOption: s.simplesOption,
    cityIbge: s.cityIbge,
    street: s.street,
    number: s.number,
    complement: s.complement,
    district: s.district,
    city: s.city,
    state: s.state,
    zipCode: s.zipCode,
    phone: s.phone,
    defaultCfop: s.defaultCfop,
    defaultCsosn: s.defaultCsosn,
    defaultNcm: s.defaultNcm,
    defaultServiceCode: s.defaultServiceCode,
    cscId: s.cscId,
    hasCsc: !!s.cscEnc,
    hasCertificate: !!s.certEnc && !!s.certPasswordEnc,
    certValidTo: s.certValidTo,
  };
}
