/** Unidades de medida do cadastro de produtos: o código vai na nota fiscal, o nome ajuda a escolher. */
export const UNITS = [
  { code: "UN", name: "Unidade", measured: false },
  { code: "KG", name: "Quilo", measured: true },
  { code: "G", name: "Grama", measured: true },
  { code: "L", name: "Litro", measured: true },
  { code: "ML", name: "Mililitro", measured: true },
  { code: "CX", name: "Caixa", measured: false },
  { code: "PCT", name: "Pacote", measured: false },
  { code: "DZ", name: "Dúzia", measured: false },
] as const;

export const UNIT_CODES: string[] = UNITS.map((u) => u.code);

const find = (code: string) => UNITS.find((u) => u.code === code.toUpperCase());

/** Nome por extenso; unidade fora da lista (veio de um XML, por exemplo) fica com o próprio código. */
export const unitName = (code: string) => find(code)?.name ?? code;

/** Peso ou volume: aceita fração (0,5 KG). As demais são contadas em inteiros. */
export const isMeasured = (code: string) => find(code)?.measured ?? false;
