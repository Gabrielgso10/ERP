/** Temas de cores da empresa. As cores de cada um estão em src/app/themes.css. */
export const THEMES = [
  { value: "pinho", label: "Verde pinho" },
  { value: "oceano", label: "Azul oceano" },
  { value: "ameixa", label: "Ameixa" },
  { value: "rosa", label: "Rosa chá" },
  { value: "terracota", label: "Terracota" },
  { value: "grafite", label: "Grafite" },
] as const;

export type Theme = (typeof THEMES)[number]["value"];
export const DEFAULT_THEME: Theme = "pinho";

export function isTheme(value: unknown): value is Theme {
  return THEMES.some((t) => t.value === value);
}

/** Valor do banco para a tela: um tema que deixou de existir volta ao padrão. */
export function themeOf(value: string | null | undefined): Theme {
  return isTheme(value) ? value : DEFAULT_THEME;
}
