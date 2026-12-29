import { expect, test } from "@playwright/test";
import { Client } from "pg";
import { acceptConfirm, choose, openCashRegister, signup, uniqueEmail } from "./helpers";

test("vende parcelado, recebe uma parcela em partes e confere o caixa", async ({ page }) => {
  const email = uniqueEmail("crediario");
  await signup(page, { company: "Loja Crediário", name: "Dona", email, segment: "comercio" });
  const db = new Client({ connectionString: process.env.DATABASE_URL });
  await db.connect();
  try {
    const { rows } = await db.query("select company_id from users where email = $1", [email]);
    const id = rows[0].company_id;
    await db.query("insert into products (company_id, name, price_cents, stock_qty) values ($1, 'Perfume de teste', 30000, 5)", [id]);
    await db.query("insert into customers (company_id, name, phone) values ($1, 'Ana Cliente', '11999990000')", [id]);
  } finally {
    await db.end();
  }
  await openCashRegister(page);

  await page.goto("/pdv");
  await page.locator("[name=search]").fill("perfume de teste");
  await page.keyboard.press("Enter");
  await page.getByRole("button", { name: "+ Crediário" }).click();
  // Entrada de R$ 60 e o resto em 3x.
  await page.getByLabel("Valor", { exact: true }).fill("240,00");
  await page.getByRole("button", { name: "+ Dinheiro" }).click();
  await page.locator("[name=creditCount]").selectOption("3");
  await expect(page.getByText(/^1\/3 ·/)).toBeVisible();
  await page.getByRole("button", { name: /Finalizar/ }).click();
  await expect(page.getByText("Escolha o cliente para vender no crediário.")).toBeVisible();
  await choose(page.getByRole("combobox", { name: /cliente/i }), "ana");
  await page.getByRole("button", { name: /Finalizar/ }).click();
  await expect(page.getByText(/Venda nº 1 registrada/)).toBeVisible();

  await page.goto("/crediario");
  await expect(page.locator("tbody tr")).toHaveCount(3);
  await page.getByRole("link", { name: "Ana Cliente" }).first().click();
  await page.waitForURL(/\/crediario\/.+/);
  await page.getByRole("button", { name: "Receber parcela 1/3 da venda 1" }).click();
  await page.fill("[name=amount]", "50,00");
  await expect(page.getByText(/Faltam R\$\s30,00/)).toBeVisible();
  await page.getByRole("button", { name: "Confirmar recebimento" }).click();
  await expect(page.getByText(/R\$\s50,00 em .* Dinheiro/)).toBeVisible();
  await expect(page.getByText(/R\$\s190,00/)).toBeVisible();

  // Abertura 100 + entrada 60 + parcela 50.
  await page.goto("/caixa");
  await expect(page.getByText(/Esperado: R\$\s210,00/)).toBeVisible();

  await page.goBack();
  await page.getByRole("button", { name: /Desfazer recebimento/ }).click();
  await acceptConfirm(page);
  await expect(page.getByText(/R\$\s240,00/)).toBeVisible();

  // Quem já deve aparece no PDV antes de parcelar de novo.
  await page.goto("/pdv");
  await page.locator("[name=search]").fill("perfume de teste");
  await page.keyboard.press("Enter");
  await choose(page.getByRole("combobox", { name: /cliente/i }), "ana");
  await page.getByRole("button", { name: "+ Crediário" }).click();
  await expect(page.getByText(/Ana Cliente já deve R\$\s240,00/)).toBeVisible();
});
