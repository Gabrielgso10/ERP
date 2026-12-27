import type { NextConfig } from "next";

// Cabeçalhos de segurança em todas as respostas.
const securityHeaders = [
  { key: "X-Frame-Options", value: "DENY" },
  { key: "X-Content-Type-Options", value: "nosniff" },
  { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
  { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=(), payment=()" },
  { key: "Cross-Origin-Opener-Policy", value: "same-origin" },
  {
    key: "Content-Security-Policy",
    // Next precisa de inline para hidratação; nada de scripts de terceiros.
    value: [
      "default-src 'self'",
      "script-src 'self' 'unsafe-inline'" + (process.env.NODE_ENV === "development" ? " 'unsafe-eval'" : ""),
      "style-src 'self' 'unsafe-inline'",
      "img-src 'self' data: blob:",
      "font-src 'self' data:",
      "connect-src 'self'",
      "frame-ancestors 'none'",
      "form-action 'self'",
      "base-uri 'self'",
      "object-src 'none'",
    ].join("; "),
  },
];

// ERP é 100% dinâmico (dados por empresa/usuário), então não usamos
// Cache Components por enquanto. Dá para ligar depois em telas públicas.
const nextConfig: NextConfig = {
  // .next/standalone (servidor Node enxuto) só na imagem Docker, que define NEXT_STANDALONE=1.
  // Fora dela, `npm start` (next start) roda sem o aviso de incompatibilidade com standalone.
  output: process.env.NEXT_STANDALONE === "1" ? "standalone" : undefined,
  poweredByHeader: false,
  // Bibliotecas fiscais (SOAP, assinatura XML, libxml nativa): ficam fora do bundle e rodam no Node.
  // Na imagem Docker vão com o node_modules de produção completo (ver Dockerfile).
  serverExternalPackages: ["@nfewizard/nfce", "@nfewizard/nfse", "@nfewizard/shared", "libxmljs2", "node-forge"],
  experimental: {
    // Upload do certificado A1 (.pfx) por server action.
    serverActions: { bodySizeLimit: "3mb" },
  },
  async headers() {
    return [{ source: "/:path*", headers: securityHeaders }];
  },
  turbopack: {
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
};

export default nextConfig;
