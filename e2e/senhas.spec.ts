import { expect, test } from "@playwright/test";
import { login, logout, PASSWORD, signup, uniqueEmail } from "./helpers";

test("administrador desbloqueia e restaura a senha; o dono volta com o código de recuperação", async ({ page, browser }) => {
  const owner = uniqueEmail("dona");
  const staff = uniqueEmail("func");
  await signup(page, { company: "Mercearia Lume", name: "Dona Rute", email: owner, segment: "padaria" });
  await page.goto("/equipe/novo");
  await page.fill("[name=name]", "Tadeu Lopes");
  await page.fill("[name=email]", staff);
  await page.fill("[name=functionName]", "Caixa");
  await page.check("[name=permissions][value=vender]");
  await page.fill("[name=password]", "tadeu-9182");
  await page.getByRole("button", { name: "Cadastrar" }).click();
  await expect(page.getByText(/Não use nome, e-mail/)).toBeVisible();
  // O erro na senha não pode desmarcar os acessos escolhidos.
  await expect(page.locator("[name=permissions]:checked")).toHaveCount(1);
  await page.fill("[name=password]", "provisoria1");
  await page.getByRole("button", { name: "Cadastrar" }).click();
  await expect(page.getByText("Acesso criado.")).toBeVisible();

  const other = await (await browser.newContext()).newPage();
  for (let i = 0; i < 5; i++) {
    await login(other, staff, "errada-0000");
    await expect(other.getByText("E-mail ou senha incorretos")).toBeVisible();
  }
  await login(other, staff, "provisoria1");
  await expect(other.getByText(/peça ao administrador para desbloquear/)).toBeVisible();

  await page.goto("/equipe");
  await expect(page.getByRole("row", { name: /Tadeu/ })).toContainText("Bloqueado");
  await page.getByRole("link", { name: "Tadeu Lopes" }).click();
  await expect(page.getByText(/Bloqueado por errar a senha/)).toBeVisible();
  await page.getByRole("button", { name: "Desbloquear agora" }).click();
  await expect(page.getByText(/já pode tentar entrar de novo/)).toBeVisible();
  await expect(page.getByText(/Desbloqueio por Dona Rute/)).toBeVisible();
  await login(other, staff, "provisoria1");
  await other.waitForURL("**/trocar-senha");

  await page.fill("[name=password]", "provisoria2");
  await page.getByRole("button", { name: "Definir senha provisória" }).click();
  await expect(page.getByText(/Senha provisória definida/)).toBeVisible();
  await logout(other);
  await login(other, staff, "provisoria2");
  await other.waitForURL("**/trocar-senha");

  await page.goto("/equipe");
  await page.getByRole("link", { name: "Gere o seu código" }).click();
  await page.fill("[name=recoveryPassword]", PASSWORD);
  await page.getByRole("button", { name: "Gerar código" }).click();
  const code = await page.locator("[data-recovery-code]").innerText();
  await page.reload();
  await expect(page.getByText(code)).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Gerar novo código" })).toBeVisible();

  await logout(page);
  await page.goto("/login");
  await page.getByRole("link", { name: "Esqueci minha senha" }).click();
  await page.waitForURL("**/recuperar");
  await page.fill("[name=email]", owner);
  await page.fill("[name=code]", code.toLowerCase());
  await page.fill("[name=password]", "girassol-5937");
  await page.fill("[name=confirm]", "girassol-5937");
  await page.getByRole("button", { name: "Criar nova senha" }).click();
  await expect(page.getByText(/Senha criada/)).toBeVisible();
  await login(page, owner, "girassol-5937");
  await page.waitForURL("**/painel");
});
