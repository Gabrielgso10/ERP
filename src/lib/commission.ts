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

/** Rateia primeiro entre tipos, como o relatório. Dentro do tipo, a diferença
 * entre acumulados preserva o total mesmo quando há várias frações de centavo. */
export function saleCommissions(
  lines: readonly { kind: "product" | "service"; totalCents: number }[],
  net: number,
  rates: { commissionBps: number; productCommissionBps: number },
) {
  // A multiplicação de dois valores int4 pode exceder a precisão inteira de Number.
  function share(part: number, total: number, gross: number) {
    if (!gross) return 0;
    return Number((BigInt(part) * BigInt(total) + BigInt(Math.floor(gross / 2))) / BigInt(gross));
  }
  const gross = { product: 0, service: 0 };
  for (const line of lines) gross[line.kind] += line.totalCents;
  const products = share(gross.product, net, gross.product + gross.service);
  const bases = { product: products, service: net - products };
  const accrued = { product: 0, service: 0 };
  const paid = { product: 0, service: 0 };
  return lines.map(({ kind, totalCents }) => {
    const bps = kind === "product" ? rates.productCommissionBps : rates.commissionBps;
    accrued[kind] += totalCents;
    const cumulative = commissionCents(share(accrued[kind], bases[kind], gross[kind]), bps);
    const amount = cumulative - paid[kind];
    paid[kind] = cumulative;
    return { commissionBps: bps, commissionCents: amount };
  });
}
