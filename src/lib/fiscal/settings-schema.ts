import { grupoCsosn, CSOSN_NAO_SUPORTADO } from "./csosn";
import { z } from "zod";
import { isValidCnpj, normalizeCnpj, onlyDigits } from "../format";

const opt = z
  .string()
  .trim()
  .optional()
  .transform((v) => (v ? v : null));
const digits = (len: number, label: string) =>
  opt.transform((v, ctx) => {
    if (!v) return null;
    const d = onlyDigits(v);
    if (d.length !== len) {
      ctx.addIssue({ code: "custom", message: `${label} deve ter ${len} dígitos` });
      return z.NEVER;
    }
    return d;
  });
const check = z
  .string()
  .nullable()
  .optional()
  .transform((v) => v === "on");

/** Formulário de Configurações > Nota fiscal (segredos vão à parte). */
export const fiscalSettingsSchema = z.object({
  environment: z.enum(["simulacao", "homologacao", "producao"]),
  nfceEnabled: check,
  nfseEnabled: check,
  autoEmit: check,
  legalName: opt,
  tradeName: opt,
  cnpj: opt.transform((v, ctx) => {
    if (!v) return null;
    const c = normalizeCnpj(v);
    if (!isValidCnpj(c)) {
      ctx.addIssue({ code: "custom", message: "CNPJ inválido" });
      return z.NEVER;
    }
    return c;
  }),
  stateRegistration: opt.transform((v) => (v ? v.toUpperCase() === "ISENTO" ? "ISENTO" : onlyDigits(v) : null)),
  municipalRegistration: opt,
  crt: z.coerce.number().int().refine((v) => [1, 2, 4].includes(v), "Regime não suportado"),
  simplesOption: z.coerce.number().int().refine((v) => [1, 2, 3].includes(v), "Opção inválida"),
  cityIbge: digits(7, "Código IBGE"),
  street: opt,
  number: opt,
  complement: opt,
  district: opt,
  city: opt,
  state: opt.transform((v) => (v ? v.toUpperCase().slice(0, 2) : null)),
  zipCode: digits(8, "CEP"),
  phone: opt.transform((v) => (v ? onlyDigits(v) : null)),
  nfceSeries: z.string().trim().regex(/^\d{1,3}$/, "Série de 1 a 3 dígitos").default("1"),
  dpsSeries: z.string().trim().regex(/^\d{1,5}$/, "Série de 1 a 5 dígitos").default("1"),
  cscId: opt.transform((v, ctx) => {
    if (!v) return null;
    const n = Number(onlyDigits(v));
    if (!n) {
      ctx.addIssue({ code: "custom", message: "ID do CSC inválido" });
      return z.NEVER;
    }
    return n;
  }),
  defaultCfop: z.string().trim().regex(/^\d{4}$/, "CFOP tem 4 dígitos").default("5102"),
  defaultCsosn: z.string().trim().refine((code) => grupoCsosn(code) !== null, CSOSN_NAO_SUPORTADO).default("102"),
  defaultNcm: digits(8, "NCM"),
  defaultServiceCode: digits(6, "Código de tributação nacional"),
});

export type FiscalSettingsInput = z.infer<typeof fiscalSettingsSchema>;
