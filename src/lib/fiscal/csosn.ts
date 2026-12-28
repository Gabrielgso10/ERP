// MOC N10d e N10g. O nome do grupo não substitui o CSOSN informado no item.
const grupo102 = ["102", "103", "300", "400"];
export const CSOSN_ACEITOS = grupo102.join(", ") + " e 500";

/** Apenas grupos que o emissor sabe montar sem estimar valores de retenção. */
export function grupoCsosn(code: string) {
  if (grupo102.includes(code)) return "ICMSSN102";
  if (code === "500") return "ICMSSN500";
  return null;
}

export const CSOSN_NAO_SUPORTADO = `CSOSN não suportado na NFC-e. O emissor implementa ${CSOSN_ACEITOS}. Confira o enquadramento com o contador.`;

export function icmsSimples(code: string, orig: number) {
  const group = grupoCsosn(code);
  if (!group) throw new Error(CSOSN_NAO_SUPORTADO);
  return { [group]: { orig, CSOSN: Number(code) } };
}
