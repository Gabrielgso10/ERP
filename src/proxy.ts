import { NextResponse, type NextRequest } from "next/server";
import { SESSION_COOKIE, verifySession } from "@/lib/session";

// Checagem otimista: só redireciona quem não tem cookie válido.
// A autorização de verdade acontece em requireSession() no servidor.
const PUBLIC_PATHS = ["/login", "/cadastro"];
// A logo aparece na tela de entrada; a rota decide sozinha de qual empresa mostrar.
const OPEN_PATHS = ["/api/health", "/logo"];

export async function proxy(request: NextRequest) {
  const { pathname } = request.nextUrl;
  if (OPEN_PATHS.includes(pathname)) return NextResponse.next();
  const isPublic = pathname === "/" || PUBLIC_PATHS.some((p) => pathname.startsWith(p));
  const session = await verifySession(request.cookies.get(SESSION_COOKIE)?.value);

  if (!isPublic && !session) {
    return NextResponse.redirect(new URL("/login", request.url));
  }
  // Quem já está logado e abre a página inicial vai direto ao painel. Login e cadastro conferem a
  // sessão no servidor (o cookie pode ter sido revogado), senão viraria um vai e volta infinito.
  if (session && pathname === "/") {
    return NextResponse.redirect(new URL("/painel", request.url));
  }
  return NextResponse.next();
}

export const config = {
  matcher: ["/((?!_next/static|_next/image|favicon.ico|.*\\.(?:png|svg|jpg|ico)$).*)"],
};
