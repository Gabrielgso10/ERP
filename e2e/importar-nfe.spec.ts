import path from "node:path";
import { expect, test } from "@playwright/test";
import { signup, uniqueEmail } from "./helpers";

const XML = path.join(__dirname, "..", "tests", "fixtures", "nfe-fornecedor.xml");

test("compras: importa o XML da NF-e do fornecedor, converte saco em kg e dá entrada", async ({ page }) => {
  await signup(page, { company: "Padaria XML", name: "Dono Teste", email: uniqueEmail("xml"), segment: "padaria" });

  await page.goto("/compras");
  await page.getByRole("link", { name: "Importar XML da nota" }).click();
  await page.setInputFiles("input[name=xml]", XML);
  await page.getByRole("button", { name: "Ler a nota" }).click();
  await expect(page.getByText("Distribuidora Fictícia", { exact: true })).toBeVisible();
  await expect(page.getByText("Será cadastrado")).toBeVisible();
  await expect(page.getByText("R$ 400,50")).toBeVisible();

  // Item 1: farinha (insumo da padaria de exemplo). 2 sacos de 25 kg = 50 kg no estoque.
  const farinha = page.getByLabel("Produto do item 1");
  const farinhaOption = await farinha.locator("option", { hasText: /Farinha/i }).first().getAttribute("value");
  await farinha.selectOption(farinhaOption!);
  await page.getByLabel("Quantidade que entra no estoque do item 1").fill("50");
  await expect(page.getByText("Nota em SC: confira a conversão")).toBeVisible();

  // Item 2: produto novo para vender.
  await expect(page.getByLabel("Produto do item 2")).toHaveValue("novo");
  await page.getByLabel("Preço de venda do item 2").fill("29,90");
  await page.getByRole("button", { name: "Criar a compra" }).click();

  await page.waitForURL(/\/compras\/[0-9a-f-]{36}\?importada=1/);
  await expect(page.getByText("Compra criada a partir da nota.")).toBeVisible();
  await expect(page.getByLabel("Nº da nota do fornecedor")).toHaveValue("1234");

  page.once("dialog", (d) => d.accept());
  await page.getByRole("button", { name: "Dar entrada no estoque" }).first().click();
  await page.waitForURL(/recebida=1/);

  // Importar de novo a mesma nota é bloqueado.
  await page.goto("/compras/importar");
  await page.setInputFiles("input[name=xml]", XML);
  await page.getByRole("button", { name: "Ler a nota" }).click();
  await expect(page.getByText(/Esta nota já foi importada na/)).toBeVisible();

  await page.goto("/produtos?q=caf");
  await expect(page.getByRole("link", { name: "Café Torrado 500g" })).toBeVisible();
});
