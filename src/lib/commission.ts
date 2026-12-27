/** Comissão do profissional, guardada em centésimos de ponto percentual (40% = 4000). */

/** "40", "37,5" ou "37.5" → 3750. Vazio → 0. Fora de 0–100 ou inválido → null. */
export function parsePercentToBps(input: string | null | undefined): number | null {
  const v = (input ?? "").trim().replace("%", "").replace(",", ".");
  if (!v) return 0;
  if (!/^\d{1,3}(\.\d{1,2})?$/.test(v)) return null;
  const bps = Math.round(Number(v) * 100);
  return bps >= 0 && bps <= 10000 ? bps : null;
}

/** 3750 → "37,5". 0 → "". */
export function bpsToInput(bps: number): string {
  if (!bps) return "";
  return (bps / 100).toFixed(2).replace(/\.?0+$/, "").replace(".", ",");
}

/** Comissão sobre os serviços (já com o desconto rateado), arredondada ao centavo. */
export function commissionCents(servicesCents: number, bps: number): number {
  return Math.round((servicesCents * bps) / 10000);
}

/** Comissão total: percentual próprio sobre serviços e outro sobre produtos. */
export function totalCommissionCents(servicesCents: number, servicesBps: number, productsCents: number, productsBps: number): number {
  return commissionCents(servicesCents, servicesBps) + commissionCents(productsCents, productsBps);
}
