import { expect, test } from "@playwright/test";
import { Client } from "pg";
import { login, logout, PASSWORD, openCashRegister, signup, uniqueEmail } from "./helpers";

test("painel móvel distingue uma contingência antiga e não a exibe em outra empresa", async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 812 });
  const email = uniqueEmail("pendente");
  await signup(page, { company: "Padaria A", name: "Dono A", email, segment: "padaria" });
  await openCashRegister(page);
  await page.goto("/pdv");
  await page.getByRole("button", { name: /^Coxinha/ }).click();
  await page.getByRole("button", { name: "+ Pix" }).click();
  await page.getByRole("button", { name: "Finalizar venda" }).click();
  await expect(page.getByText(/Venda nº .* registrada/)).toBeVisible();

  // Apenas no banco de teste. Não inicializa emissor nem envia nota.
  const db = new Client({ connectionString: process.env.DATABASE_URL });
  await db.connect();
  try {
    const result = await db.query(`insert into fiscal_documents
      (company_id, sale_id, kind, environment, status, series, number, total_cents, created_at)
      select s.company_id, s.id, 'nfce', 'simulacao', 'contingencia', '1', 1, s.total_cents, now()-interval '40 days'
      from sales s join users u on u.company_id=s.company_id where u.email=$1`, [email]);
    expect(result.rowCount).toBe(1);
  } finally {
    await db.end();
  }
  await page.goto("/painel");
  const alert = page.getByRole("status").filter({ hasText: "1 NFC-e em contingência" });
  await expect(alert).toContainText("primeiro dia útil após a emissão");
  await expect(page.getByRole("link", { name: "Transmitir em Notas fiscais" })).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  // Testa o mesmo painel com a sessão do funcionário criado pela equipe.
  const staff = uniqueEmail("equipe");
  await page.goto("/equipe/novo");
  await page.fill("[name=name]", "Caixa Painel");
  await page.fill("[name=email]", staff);
  await page.selectOption("[name=role]", "staff");
  await page.fill("[name=password]", "provisoria1");
  await page.getByRole("button", { name: "Cadastrar" }).click();
  await expect(page.getByText("Acesso criado.")).toBeVisible();
  await logout(page);
  await login(page, staff, "provisoria1");
  await page.waitForURL("**/trocar-senha");
  await page.fill("[name=current]", "provisoria1");
  await page.fill("[name=password]", PASSWORD);
  await page.fill("[name=confirm]", PASSWORD);
  await page.getByRole("button", { name: "Criar senha e entrar" }).click();
  await page.waitForURL("**/painel");
  await expect(alert).toContainText("Avise o dono ou o gerente");
  await expect(page.getByRole("link", { name: "Transmitir em Notas fiscais" })).toHaveCount(0);
  await page.goto("/notas");
  await expect(page).toHaveURL(/\/painel/);
  await logout(page);
  await signup(page, { company: "Padaria B", name: "Dono B", email: uniqueEmail("outra"), segment: "padaria" });
  await expect(page.getByText(/NFC-e em contingência/)).toHaveCount(0);
});
