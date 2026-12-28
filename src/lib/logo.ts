/** Limite do arquivo já reduzido pelo navegador (ver src/components/logo-image.ts). */
export const LOGO_MAX_BYTES = 1024 * 1024;

export type LogoMime = "image/png" | "image/jpeg" | "image/webp";

/**
 * Tipo da imagem pelo conteúdo, não pelo nome nem pelo tipo informado no envio.
 * SVG fica de fora no servidor porque pode carregar scripts; o navegador já converte SVG em PNG.
 */
export function sniffLogo(bytes: Uint8Array): LogoMime | null {
  const at = (offset: number, ...sig: number[]) => sig.every((b, i) => bytes[offset + i] === b);
  if (at(0, 0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a)) return "image/png";
  if (at(0, 0xff, 0xd8, 0xff)) return "image/jpeg";
  if (at(0, 0x52, 0x49, 0x46, 0x46) && at(8, 0x57, 0x45, 0x42, 0x50)) return "image/webp";
  return null;
}
