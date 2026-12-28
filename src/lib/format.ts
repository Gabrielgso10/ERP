/** Utilitários de formatação e conversão (padrão brasileiro). */

const brl = new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL" });

export function formatMoney(cents: number): string {
  return brl.format(cents / 100);
}

/** "1.234,56" | "1234.56" | "R$ 10" -> centavos (inteiro). Retorna null se inválido. */
export function parseMoneyToCents(input: string | null | undefined): number | null {
  if (input == null) return null;
  let s = String(input).replace(/R\$|\s/g, "").trim();
  if (s === "") return null;
  if (s.includes(",")) {
    s = s.replace(/\./g, "").replace(",", ".");
  }
  if (!/^-?\d+(\.\d{1,2})?$/.test(s)) return null;
  return Math.round(Number(s) * 100);
}

/** Centavos -> "12,50" para preencher inputs. */
export function centsToInput(cents: number): string {
  return (cents / 100).toFixed(2).replace(".", ",");
}

/** "1,5" | "1.5" -> "1.500" (string decimal com 3 casas). Null se inválido. */
export function parseQuantity(input: string | null | undefined): string | null {
  if (input == null) return null;
  const s = String(input).trim().replace(",", ".");
  if (s === "") return null;
  if (!/^-?\d+(\.\d{1,3})?$/.test(s)) return null;
  return Number(s).toFixed(3);
}

export function formatQuantity(q: string | number): string {
  const n = Number(q);
  return n.toLocaleString("pt-BR", { maximumFractionDigits: 3 });
}

export function onlyDigits(s: string | null | undefined): string {
  return (s ?? "").replace(/\D/g, "");
}

/** Valida CPF (11 dígitos) pelos dígitos verificadores. */
export function isValidCpf(value: string): boolean {
  const cpf = onlyDigits(value);
  if (cpf.length !== 11 || /^(\d)\1{10}$/.test(cpf)) return false;
  const calc = (len: number) => {
    let sum = 0;
    for (let i = 0; i < len; i++) sum += Number(cpf[i]) * (len + 1 - i);
    const r = (sum * 10) % 11;
    return r === 10 ? 0 : r;
  };
  return calc(9) === Number(cpf[9]) && calc(10) === Number(cpf[10]);
}

/** Normaliza CNPJ: remove pontuação e deixa maiúsculo (CNPJ pode ser alfanumérico desde jul/2026). */
export function normalizeCnpj(value: string | null | undefined): string {
  // Remova só a máscara. Não transforme símbolos inválidos em um documento válido.
  return (value ?? "").replace(/[.\/\s-]/g, "").replace(/[a-z]/g, (c) => c.toUpperCase());
}

/**
 * Valida CNPJ numérico ou alfanumérico (IN RFB 2.229/2024): 12 posições
 * alfanuméricas + 2 dígitos verificadores; cada caractere vale (código ASCII - 48).
 */
export function isValidCnpj(value: string): boolean {
  const cnpj = normalizeCnpj(value);
  if (!/^[0-9A-Z]{12}\d{2}$/.test(cnpj) || /^(\d)\1{13}$/.test(cnpj)) return false;
  const val = (c: string) => c.charCodeAt(0) - 48;
  const calc = (len: number) => {
    const weights = len === 12 ? [5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2] : [6, 5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2];
    let sum = 0;
    for (let i = 0; i < len; i++) sum += val(cnpj[i]) * weights[i];
    const r = sum % 11;
    return r < 2 ? 0 : 11 - r;
  };
  return calc(12) === Number(cnpj[12]) && calc(13) === Number(cnpj[13]);
}

/** CPF (11 dígitos) ou CNPJ (14, numérico ou alfanumérico). */
export function isValidDocument(value: string): boolean {
  const d = normalizeCnpj(value);
  return d.length === 11 ? isValidCpf(d) : isValidCnpj(d);
}

export function formatDocument(doc: string | null | undefined): string {
  const d = normalizeCnpj(doc);
  if (/^\d{11}$/.test(d)) return d.replace(/(\d{3})(\d{3})(\d{3})(\d{2})/, "$1.$2.$3-$4");
  if (d.length === 14) return d.replace(/(\w{2})(\w{3})(\w{3})(\w{4})(\d{2})/, "$1.$2.$3/$4-$5");
  return doc ?? "";
}

export function formatPhone(phone: string | null | undefined): string {
  const d = onlyDigits(phone);
  if (d.length === 11) return d.replace(/(\d{2})(\d{5})(\d{4})/, "($1) $2-$3");
  if (d.length === 10) return d.replace(/(\d{2})(\d{4})(\d{4})/, "($1) $2-$3");
  return phone ?? "";
}

/** Fuso usado nas telas e filtros de data (Brasília, sem horário de verão desde 2019). */
export const TIME_ZONE = "America/Sao_Paulo";

const dateTimeFmt = new Intl.DateTimeFormat("pt-BR", { timeZone: TIME_ZONE, dateStyle: "short", timeStyle: "short" });

export function formatDateTime(d: Date | string): string {
  return dateTimeFmt.format(new Date(d));
}

/** Data de hoje (AAAA-MM-DD) no fuso de Brasília. */
export function todayISO(now: Date = new Date()): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone: TIME_ZONE }).format(now);
}

/** Intervalo [início, fim) de um dia AAAA-MM-DD no fuso de Brasília (UTC-3). */
export function dayRange(isoDate: string): { from: Date; to: Date } | null {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(isoDate)) return null;
  const from = new Date(`${isoDate}T00:00:00-03:00`);
  if (Number.isNaN(from.getTime())) return null;
  return { from, to: new Date(from.getTime() + 24 * 60 * 60 * 1000) };
}
