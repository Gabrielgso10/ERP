import { expect, test } from "@playwright/test";
import { openCashRegister, signup, uniqueEmail } from "./helpers";

test("PDV encontra nomes sem acentos e preserva a grafia no carrinho", async ({ page }) => {
  await signup(page, { company: "Padaria Busca", name: "Dono Teste", email: uniqueEmail("busca"), segment: "padaria" });
  await openCashRegister(page);
  await page.goto("/pdv");
  const search = page.locator('input[name="search"]');
  await search.fill("  PAO FRANCES  ");
  await expect(page.getByRole("button", { name: /^Pão francês/ })).toBeVisible();
  await search.press("Enter");
  const quantity = page.getByLabel("Quantidade de Pão francês");
  await expect(quantity).toHaveValue("1");
  await search.fill("Pão francês");
  await page.getByRole("button", { name: /^Pão francês/ }).click();
  await expect(quantity).toHaveValue("2");
});

test("salão: encontra serviços sem acentos", async ({ page }) => {
  await signup(page, { company: "Salão Busca", name: "Dono Teste", email: uniqueEmail("salao"), segment: "salao" });
  await openCashRegister(page);
  await page.goto("/pdv");
  const search = page.locator('input[name="search"]');
  for (const [term, name] of [["HIDRATACAO", "Hidratação"], ["coloracao", "Coloração"]]) {
    await search.fill(term);
    await search.press("Enter");
    await expect(page.getByLabel("Quantidade de " + name)).toHaveValue("1");
  }
});

test("leitor: soma quantidade pelo EAN e pelo SKU em minúsculas", async ({ page }) => {
  await signup(page, { company: "Padaria Leitor", name: "Dono Teste", email: uniqueEmail("ean"), segment: "padaria" });
  await page.goto("/produtos/novo");
  await page.fill('[name="name"]', "Café do teste");
  await page.fill('[name="sku"]', "CAF-01");
  await page.fill('[name="barcode"]', "7891234567895");
  await page.fill('[name="price"]', "12,00");
  await page.fill('[name="stockQty"]', "10");
  await page.getByRole("button", { name: "Salvar" }).click();
  await page.waitForURL("**/produtos");
  await openCashRegister(page);
  await page.goto("/pdv");
  const search = page.locator('input[name="search"]');
  const quantity = page.getByLabel("Quantidade de Café do teste");
  await search.fill("3*7891234567895");
  await search.press("Enter");
  await expect(quantity).toHaveValue("3");
  await search.fill("caf-01");
  await search.press("Enter");
  await expect(quantity).toHaveValue("4");
});

test("quantidade por nome só entra automaticamente com resultado único", async ({ page }) => {
  await signup(page, { company: "Padaria Quantidade", name: "Dono Teste", email: uniqueEmail("quant"), segment: "padaria" });
  await openCashRegister(page);
  await page.goto("/pdv");
  const search = page.locator('input[name="search"]');
  for (const term of ["pao", "3*pao"]) {
    await search.fill(term);
    await expect(page.getByRole("button", { name: /^Pão/ })).toHaveCount(2);
    await search.press("Enter");
    await expect(page.getByText(/Mais de um item encontrado/)).toBeVisible();
    await expect(page.getByLabel(/^Quantidade de/)).toHaveCount(0);
  }
  await search.fill("3*pao frances");
  await search.press("Enter");
  await expect(page.getByLabel("Quantidade de Pão francês")).toHaveValue("3");
  await search.fill("0,5*pao");
  await page.getByRole("button", { name: /^Pão francês/ }).click();
  await expect(page.getByLabel("Quantidade de Pão francês")).toHaveValue("3,5");
});
