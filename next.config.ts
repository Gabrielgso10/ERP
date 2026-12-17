import type { NextConfig } from "next";

// ERP é 100% dinâmico (dados por empresa/usuário), então não usamos
// Cache Components por enquanto. Dá para ligar depois em telas públicas.
const nextConfig: NextConfig = {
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
