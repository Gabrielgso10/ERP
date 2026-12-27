/** Texto para comparar em buscas: minúsculo e sem acento ("Pão" encontra "pao" e vice-versa). */
export function normalizeText(text: string): string {
  return text.trim().toLowerCase().normalize("NFD").replace(/\p{M}/gu, "");
}

/** Filtra opções pelo texto digitado; as que começam com ele vêm primeiro. Usa `searchName`, já normalizado. */
export function filterOptions<T extends { searchName: string }>(options: T[], query: string, limit: number): T[] {
  const term = normalizeText(query);
  if (!term) return options.slice(0, limit);
  const starts: T[] = [];
  const contains: T[] = [];
  for (const o of options) {
    const at = o.searchName.indexOf(term);
    if (at === 0) starts.push(o);
    else if (at > 0 && contains.length < limit) contains.push(o);
    if (starts.length >= limit) break;
  }
  return [...starts, ...contains].slice(0, limit);
}
