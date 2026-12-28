import { grupoCsosn, CSOSN_NAO_SUPORTADO } from "./fiscal/csosn";
import { z } from "zod";
import {
  isValidDocument,
  normalizeCnpj,
  onlyDigits,
  parseMoneyToCents,
  parseQuantity,
} from "./format";
import { passwordProblem } from "./permissions";

/** Campo de texto opcional: string vazia vira null. */
const optText = z
  .string()
  .trim()
  .max(2000, "Texto muito longo (máximo 2.000 caracteres)")
  .transform((v) => (v === "" ? null : v))
  .nullable()
  .optional()
  .transform((v) => v ?? null);

const money = (label: string) =>
  z
    .string()
    .optional()
    .transform((v, ctx) => {
      if (v == null || v.trim() === "") return 0;
      const cents = parseMoneyToCents(v);
      if (cents == null || cents < 0) {
        ctx.addIssue({ code: "custom", message: `${label} inválido` });
        return z.NEVER;
      }
      return cents;
    });

const quantity = (label: string) =>
  z
    .string()
    .optional()
    .transform((v, ctx) => {
      if (v == null || v.trim() === "") return "0.000";
      const q = parseQuantity(v);
      if (q == null) {
        ctx.addIssue({ code: "custom", message: `${label} inválido` });
        return z.NEVER;
      }
      return q;
    });

const checkbox = z
  .string()
  .nullable()
  .optional()
  .transform((v) => v === "on" || v === "true");

/** Senha nova. O que depende da pessoa (nome, e-mail, empresa) as ações conferem com passwordProblem. */
export const passwordField = z.string().superRefine((v, ctx) => {
  const problem = passwordProblem(v);
  if (problem) ctx.addIssue({ code: "custom", message: problem });
});

export const signupSchema = z.object({
  companyName: z.string().trim().min(2, "Informe o nome da empresa").max(200, "Nome muito longo"),
  name: z.string().trim().min(2, "Informe seu nome").max(200, "Nome muito longo"),
  email: z.string().trim().toLowerCase().max(254, "E-mail muito longo").pipe(z.email("E-mail inválido")),
  password: passwordField,
});

export const loginSchema = z.object({
  email: z.string().trim().toLowerCase().max(254, "E-mail muito longo").pipe(z.email("E-mail inválido")),
  password: z.string().min(1, "Informe a senha").max(200, "Senha muito longa"),
});

export const customerSchema = z.object({
  name: z.string().trim().min(2, "Informe o nome").max(200, "Nome muito longo"),
  document: z
    .string()
    .optional()
    .transform((v, ctx) => {
      const d = normalizeCnpj(v);
      if (d === "") return null;
      if (!isValidDocument(d)) {
        ctx.addIssue({ code: "custom", message: "CPF/CNPJ inválido" });
        return z.NEVER;
      }
      return d;
    }),
  phone: optText.transform((v) => (v ? onlyDigits(v) || null : null)),
  email: optText.pipe(z.email("E-mail inválido").nullable()),
  birthDate: optText.pipe(
    z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Data inválida").nullable(),
  ),
  zipCode: optText.transform((v) => (v ? onlyDigits(v) || null : null)),
  street: optText,
  number: optText,
  district: optText,
  city: optText,
  state: optText.transform((v) => (v ? v.toUpperCase().slice(0, 2) : null)),
  notes: optText,
  active: checkbox,
});

export const productSchema = z.object({
  name: z.string().trim().min(2, "Informe o nome").max(200, "Nome muito longo"),
  sku: optText,
  barcode: optText.transform((v) => (v ? onlyDigits(v) || null : null)),
  unit: z.string().trim().toUpperCase().min(1).max(6).default("UN"),
  price: money("Preço"),
  cost: money("Custo"),
  stockQty: quantity("Estoque"),
  minStock: quantity("Estoque mínimo"),
  category: optText.pipe(z.string().max(60, "Categoria muito longa").nullable()),
  ncm: optText.pipe(
    z
      .string()
      .regex(/^\d{8}$/, "NCM deve ter 8 dígitos")
      .nullable(),
  ),
  cfop: optText.pipe(z.string().regex(/^\d{4}$/, "CFOP tem 4 dígitos").nullable()),
  csosn: optText.pipe(z.string().refine((code) => grupoCsosn(code) !== null, CSOSN_NAO_SUPORTADO).nullable()),
  /** Desmarcado = insumo (não aparece no PDV). */
  sellable: checkbox,
  active: checkbox,
});

export const serviceSchema = z.object({
  name: z.string().trim().min(2, "Informe o nome").max(200, "Nome muito longo"),
  price: money("Preço"),
  durationMin: z.coerce
    .number({ message: "Duração inválida" })
    .int("Duração inválida")
    .min(0, "Duração inválida")
    .max(24 * 60, "Duração inválida"),
  serviceCode: optText.pipe(z.string().regex(/^\d{6}$/, "Código de tributação nacional tem 6 dígitos (ex.: 060101)").nullable()),
  category: optText.pipe(z.string().max(60, "Categoria muito longa").nullable()),
  active: checkbox,
});

export type FormState = {
  ok?: boolean;
  message?: string;
  errors?: Record<string, string>;
  /** Valores enviados, para repreencher o formulário quando há erro (o React limpa o form após a action). */
  values?: Record<string, string>;
};

/** Converte FormData em objeto simples (para passar ao zod). */
export function formToObject(form: FormData): Record<string, string> {
  const out: Record<string, string> = {};
  for (const [k, v] of form.entries()) {
    if (typeof v === "string") out[k] = v;
  }
  return out;
}

export function zodErrors(error: z.ZodError): Record<string, string> {
  const out: Record<string, string> = {};
  for (const issue of error.issues) {
    const key = String(issue.path[0] ?? "_");
    if (!out[key]) out[key] = issue.message;
  }
  return out;
}
