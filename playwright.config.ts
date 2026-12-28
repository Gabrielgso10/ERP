import { defineConfig, devices } from "@playwright/test";

/**
 * Testes de ponta a ponta (navegador de verdade contra o app rodando com Postgres).
 * Rodar: npm run build && npm run test:e2e   (sobe o `next start` sozinho se não houver servidor)
 */
const PORT = Number(process.env.E2E_PORT ?? 3000);

export default defineConfig({
  testDir: "./e2e",
  timeout: 60_000,
  fullyParallel: false,
  workers: 1,
  retries: process.env.CI ? 1 : 0,
  reporter: process.env.CI ? [["github"], ["list"]] : "list",
  use: {
    baseURL: process.env.E2E_BASE_URL ?? `http://localhost:${PORT}`,
    trace: "off",
    locale: "pt-BR",
    timezoneId: "America/Sao_Paulo",
  },
  projects: [{ name: "chromium", use: { ...devices["Desktop Chrome"] } }],
  webServer: process.env.E2E_BASE_URL
    ? undefined
    : {
        command: `npx next start -p ${PORT}`,
        url: `http://localhost:${PORT}/api/health`,
        // Os testes criam muitas empresas a partir do mesmo endereço.
        env: { SIGNUP_LIMIT_PER_HOUR: "1000" },
        reuseExistingServer: true,
        timeout: 60_000,
      },
});
