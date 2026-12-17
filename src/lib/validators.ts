import { z } from "zod";
import {
  isValidDocument,
  normalizeCnpj,
  onlyDigits,
  parseMoneyToCents,
  parseQuantity,
} from "./format";

/** Campo de texto opcional: string vazia vira null. */
const optText = z
  .string()
  .trim()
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

export const SEGMENTS = [
  { value: "padaria", label: "Padaria / confeitaria" },
  { value: "salao", label: "Salão de beleza" },
  { value: "barbearia", label: "Barbearia" },
  { value: "comercio", label: "Comércio / loja" },
  { value: "outro", label: "Outro" },
] as const;

export const signupSchema = z.object({
  companyName: z.string().trim().min(2, "Informe o nome da empresa"),
  segment: z.enum(["padaria", "salao", "barbearia", "comercio", "outro"]),
  name: z.string().trim().min(2, "Informe seu nome"),
  email: z.string().trim().toLowerCase().pipe(z.email("E-mail inválido")),
  password: z.string().min(8, "A senha precisa ter pelo menos 8 caracteres"),
});

export const loginSchema = z.object({
  email: z.string().trim().toLowerCase().pipe(z.email("E-mail inválido")),
  password: z.string().min(1, "Informe a senha"),
});

export const customerSchema = z.object({
  name: z.string().trim().min(2, "Informe o nome"),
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
  name: z.string().trim().min(2, "Informe o nome"),
  sku: optText,
  barcode: optText.transform((v) => (v ? onlyDigits(v) || null : null)),
  unit: z.string().trim().toUpperCase().min(1).max(6).default("UN"),
  price: money("Preço"),
  cost: money("Custo"),
  stockQty: quantity("Estoque"),
  minStock: quantity("Estoque mínimo"),
  ncm: optText.pipe(
    z
      .string()
      .regex(/^\d{8}$/, "NCM deve ter 8 dígitos")
      .nullable(),
  ),
  active: checkbox,
});

export const serviceSchema = z.object({
  name: z.string().trim().min(2, "Informe o nome"),
  price: money("Preço"),
  durationMin: z.coerce
    .number({ message: "Duração inválida" })
    .int("Duração inválida")
    .min(0, "Duração inválida")
    .max(24 * 60, "Duração inválida"),
  serviceCode: optText,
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
