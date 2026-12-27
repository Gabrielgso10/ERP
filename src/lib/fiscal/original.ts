import type { Json } from "./emissor";

// JSONB reordena propriedades. O emissor usa sua ordem para gerar as tags.
// Só armazenar a entrada fiscal, antes de a biblioteca modificá-la.
export function snapshotNfce(payload: Json) {
  return { nfceJsonV1: JSON.stringify(payload) };
}

export function originalNfce(value: unknown): Json | null {
  if (!value || typeof value !== "object" || !("nfceJsonV1" in value)) return null;
  if (typeof value.nfceJsonV1 !== "string") throw new Error("Conteúdo fiscal inválido.");
  return JSON.parse(value.nfceJsonV1);
}
