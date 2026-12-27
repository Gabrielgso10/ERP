import { expect, test } from "@playwright/test";
import { login, PASSWORD, signup, uniqueEmail } from "./helpers";

test("senha provisória não abre nada antes de ser trocada", async ({ page, browser }) => {
  await signup(page, { company: "Padaria Segura", name: "Dona Rita", email: uniqueEmail("rita"), segment: "padaria" });
  const email = uniqueEmail("gerente");
  await page.goto("/equipe/novo");
  await page.fill("[name=name]", "Gil Gerente");
  await page.fill("[name=email]", email);
  await page.check("[name=profile][value=admin]");
  await page.fill("[name=password]", "provisoria1");
  await page.getByRole("button", { name: "Cadastrar" }).click();
  await expect(page.getByText("Acesso criado.")).toBeVisible();

  const context = await browser.newContext();
  const other = await context.newPage();
  await login(other, email, "provisoria1");
  await other.waitForURL("**/trocar-senha");
  for (const path of ["/painel", "/equipe", "/vendas/00000000-0000-4000-8000-000000000000/cupom", "/configurar"]) {
    await other.goto(path);
    await expect(other, path).toHaveURL(/\/trocar-senha$/);
  }
  expect((await context.request.get("/relatorios/exportar")).status()).toBe(403);
  expect((await context.request.get("/notas/00000000-0000-4000-8000-000000000000/xml")).status()).toBe(401);

  await other.fill("[name=current]", "provisoria1");
  await other.fill("[name=password]", PASSWORD);
  await other.fill("[name=confirm]", PASSWORD);
  await other.getByRole("button", { name: "Criar senha e entrar" }).click();
  await other.waitForURL("**/painel");
  expect((await context.request.get("/relatorios/exportar")).status()).toBe(200);
  await context.close();
});

test("script injetado na página não roda, e as telas funcionam com a política ligada", async ({ page }) => {
  const violations: string[] = [];
  page.on("console", (m) => {
    if (/Content Security Policy/i.test(m.text())) violations.push(m.text());
  });
  const first = await page.goto("/");
  const second = await page.request.get("/login");
  const nonce = (h: Record<string, string>) => h["content-security-policy"].match(/'nonce-([^']+)'/)![1];
  expect(nonce(first!.headers())).not.toBe(nonce(second.headers()));
  await page.goto("/pagina-que-nao-existe");
  await signup(page, { company: "Salão CSP", name: "Lia", email: uniqueEmail("csp"), segment: "salao" });
  for (const path of ["/agenda", "/pdv", "/relatorios", "/configuracoes"]) await page.goto(path);
  expect(violations).toEqual([]);

  const ran = await page.evaluate(() => {
    document.body.insertAdjacentHTML("beforeend", `<img src="x:" onerror="window.__invadiu = 1">`);
    const s = document.createElement("div");
    s.innerHTML = `<button onclick="window.__invadiu = 1">x</button>`;
    document.body.append(s);
    s.querySelector("button")!.click();
    return new Promise((resolve) => setTimeout(() => resolve("__invadiu" in window), 300));
  });
  expect(ran).toBe(false);
  expect(violations.length).toBeGreaterThan(0);
});
