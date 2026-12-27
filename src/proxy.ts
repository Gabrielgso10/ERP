import { NextResponse, type NextRequest } from "next/server";
import { contentSecurityPolicy } from "@/lib/csp";
import { SESSION_COOKIE, verifySession } from "@/lib/session";

// Checagem otimista: só redireciona quem não tem cookie válido.
// A autorização de verdade acontece em requireSession() no servidor.
const PUBLIC_PATHS = ["/login", "/cadastro", "/recuperar"];
// A logo aparece na tela de entrada; a rota decide sozinha de qual empresa mostrar.
const OPEN_PATHS = ["/api/health", "/logo"];

/** Segue para a página com a política de segurança. O Next lê o nonce no cabeçalho da requisição e marca os próprios scripts. */
function next(request: NextRequest) {
  const csp = contentSecurityPolicy(btoa(crypto.randomUUID()));
  const headers = new Headers(request.headers);
  headers.set("Content-Security-Policy", csp);
  const response = NextResponse.next({ request: { headers } });
  response.headers.set("Content-Security-Policy", csp);
  return response;
}

export async function proxy(request: NextRequest) {
  const { pathname } = request.nextUrl;
  if (OPEN_PATHS.includes(pathname)) return next(request);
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
  return next(request);
}

export const config = {
  matcher: ["/((?!_next/static|_next/image|favicon.ico|.*\\.(?:png|svg|jpg|ico)$).*)"],
};
