/** Teto "redondo" do eixo (1, 2, 2,5 ou 5 vezes uma potência de 10), em centavos. */
export function niceCeil(cents: number) {
  if (cents <= 0) return 10000;
  const base = 10 ** Math.floor(Math.log10(cents));
  return base * ([1, 2, 2.5, 5].find((m) => cents <= m * base) ?? 10);
}
