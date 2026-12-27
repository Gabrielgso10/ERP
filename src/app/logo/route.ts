import { getSession } from "@/server/auth";
import { getLogo, rememberedCompanyId } from "@/server/branding";

/**
 * Logo da empresa da sessão ou, na tela de entrada, da última empresa que entrou neste aparelho.
 * Nunca recebe a empresa pela URL. O `?v=` só serve para o navegador buscar de novo quando a logo muda.
 */
export async function GET() {
  const companyId = (await getSession())?.companyId ?? (await rememberedCompanyId());
  const logo = companyId ? await getLogo(companyId) : null;
  if (!logo) return new Response("Não encontrado", { status: 404, headers: { "Cache-Control": "no-store" } });
  return new Response(new Uint8Array(logo.data), {
    headers: {
      "Content-Type": logo.mime,
      "Cache-Control": "private, max-age=31536000, immutable",
      Vary: "Cookie",
      "X-Content-Type-Options": "nosniff",
    },
  });
}
