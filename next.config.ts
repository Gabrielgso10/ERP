import type { NextConfig } from "next";

// Cabeçalhos de segurança em todas as respostas. A Content-Security-Policy sai do src/proxy.ts (nonce por requisição).
const securityHeaders = [
  { key: "X-Frame-Options", value: "DENY" },
  { key: "X-Content-Type-Options", value: "nosniff" },
  { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
  { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=(), payment=()" },
  { key: "Cross-Origin-Opener-Policy", value: "same-origin" },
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
  serverExternalPackages: ["@nfewizard/nfce", "@nfewizard/nfse", "@nfewizard/shared", "libxmljs2", "node-forge", "xml-crypto"],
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
