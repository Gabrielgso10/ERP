import { expect, test } from "@playwright/test";
import { signup, uniqueEmail } from "./helpers";

test("unidade de medida em destaque no cadastro e em todo o estoque", async ({ page }) => {
  await signup(page, { company: "Padaria Medida", name: "Dono", email: uniqueEmail("medida"), segment: "padaria" });

  await page.goto("/produtos/novo");
  await expect(page.getByRole("radio", { name: "UN Unidade" })).toBeChecked();
  await page.getByRole("radio", { name: "KG Quilo" }).check();
  await expect(page.getByLabel("Preço de venda por quilo (R$)")).toBeVisible();
  await page.fill("input[name=name]", "Queijo da serra");
  await page.fill("[name=stockQty]", "2,5");
  await page.fill("[name=minStock]", "1");
  // NCM errado: a recusa mantém a unidade escolhida.
  await page.fill("[name=ncm]", "123");
  await page.getByRole("button", { name: "Salvar" }).click();
  await expect(page.locator("#ncm ~ p.text-red-600")).toBeVisible();
  await expect(page.getByRole("radio", { name: "KG Quilo" })).toBeChecked();
  await page.fill("[name=ncm]", "");
  await page.getByRole("button", { name: "Salvar" }).click();
  await page.waitForURL("**/produtos");
  await expect(page.getByRole("row", { name: /Queijo da serra/ })).toContainText("2,5 KG");

  await page.goto("/estoque");
  const row = page.getByRole("row", { name: /Queijo da serra/ });
  await expect(row).toContainText("2,5 KG");
  await expect(row).toContainText("1 KG");
  await page.goto("/estoque/movimentacoes");
  await expect(page.getByRole("row", { name: /Queijo da serra/ })).toContainText("+2,5 KG");
  await page.goto("/estoque/inventario");
  await page.getByLabel("Contado de Queijo da serra em Quilo").fill("2");
  await expect(page.getByRole("row", { name: /Queijo da serra/ })).toContainText("-0,5 KG");

  // Trocar a unidade de um produto com estoque avisa que não há conversão.
  await page.goto("/estoque");
  await page.getByRole("link", { name: "Queijo da serra" }).click();
  await page.getByRole("radio", { name: "G Grama", exact: true }).check();
  await expect(page.getByText(/não converte os números: 2,5 KG em estoque passam a valer 2,5 G/)).toBeVisible();
  await page.getByRole("radio", { name: "KG Quilo" }).check();
  await expect(page.getByText(/não converte os números/)).toHaveCount(0);

  // No celular o seletor e o campo de quantidade cabem na tela.
  await page.setViewportSize({ width: 390, height: 844 });
  await page.reload();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await page.goto("/estoque/inventario");
  const box = (await page.getByLabel("Contado de Queijo da serra em Quilo").boundingBox())!;
  expect(box.x + box.width).toBeLessThanOrEqual(390);
});
