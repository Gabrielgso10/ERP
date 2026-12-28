/** Apenas grupos que o emissor sabe montar sem estimar valores de retenção. */
export function grupoCsosn(code: string) {
  if (code === "102") return "ICMSSN102";
  if (code === "500") return "ICMSSN500";
  return null;
}

export const CSOSN_NAO_SUPORTADO = "CSOSN não suportado na NFC-e. O emissor implementa 102 e 500. Confira o enquadramento com o contador.";

export function icmsSimples(code: string, orig: number) {
  const group = grupoCsosn(code);
  if (!group) throw new Error(CSOSN_NAO_SUPORTADO);
  return { [group]: { orig, CSOSN: Number(code) } };
}
