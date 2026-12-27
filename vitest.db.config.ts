import { defineConfig } from "vitest/config";
import path from "node:path";

/** Testes que usam o banco (DATABASE_URL, migrado). Rodam em série para não disputar dados. */
export default defineConfig({
  resolve: { alias: { "@": path.resolve(__dirname, "src") } },
  test: { include: ["tests/db/**/*.test.ts"], fileParallelism: false, testTimeout: 20000 },
});
