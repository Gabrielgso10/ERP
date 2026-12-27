import path from "node:path";
import { expect, test } from "@playwright/test";
import { acceptConfirm, signup, uniqueEmail } from "./helpers";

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

  await page.getByRole("button", { name: "Dar entrada no estoque" }).first().click();
  await acceptConfirm(page);
  await page.waitForURL(/recebida=1/);

  // Importar de novo a mesma nota é bloqueado.
  await page.goto("/compras/importar");
  await page.setInputFiles("input[name=xml]", XML);
  await page.getByRole("button", { name: "Ler a nota" }).click();
  await expect(page.getByText(/Esta nota já foi importada na/)).toBeVisible();

  await page.goto("/produtos?q=caf");
  await expect(page.getByRole("link", { name: "Café Torrado 500g" })).toBeVisible();
});

test("NFe sem protocolo: preserva centavos e reutiliza o produto de EAN repetido", async ({ page }) => {
  await signup(page, { company: "Loja XML", name: "Dono Teste", email: uniqueEmail("itens"), segment: "comercio" });
  const item = (i: number) => `<det nItem="${i}"><prod><cProd>C1</cProd><xProd>Café repetido</xProd>
    <cEAN>7891234567895</cEAN><uCom>UN</uCom><qCom>3.0000</qCom><vProd>10.00</vProd><vDesc>1.00</vDesc></prod></det>`;
  const xml = `<NFe xmlns="http://www.portalfiscal.inf.br/nfe"><infNFe Id="NFe35261212345678000195550010000012341000012345">
    <ide><mod>55</mod><nNF>1234</nNF><serie>1</serie></ide>
    <emit><CNPJ>12345678000195</CNPJ><xNome>Distribuidora Teste</xNome></emit>
    ${item(1)}${item(2)}
    <total><ICMSTot><vProd>20.00</vProd><vOutro>0.50</vOutro><vDesc>2.00</vDesc><vNF>18.50</vNF></ICMSTot></total>
    </infNFe></NFe>`;
  await page.goto("/compras/importar");
  await page.setInputFiles("input[name=xml]", { name: "itens.xml", mimeType: "text/xml", buffer: Buffer.from(xml) });
  await page.getByRole("button", { name: "Ler a nota" }).click();
  for (const i of [1, 2]) await page.getByLabel("Preço de venda do item " + i).fill("6,00");
  await page.getByRole("button", { name: "Criar a compra" }).click();
  await expect(page.getByText("Compra criada a partir da nota.")).toBeVisible();
  await expect(page.getByText("R$ 18,50").first()).toBeVisible();
  await page.getByRole("link", { name: "Editar pedido" }).click();
  await page.getByRole("button", { name: "Salvar pedido" }).click();
  await expect(page.getByRole("link", { name: "Editar pedido" })).toBeVisible();
  await expect(page.getByText("R$ 18,50").first()).toBeVisible();
  await page.goto("/produtos?q=repetido");
  await expect(page.getByRole("link", { name: "Café repetido" })).toHaveCount(1);
});

test("indTot=0 aparece para conferência sem gerar linha de compra", async ({ page }) => {
  await signup(page, { company: "Loja teste", name: "Dono Teste", email: uniqueEmail("indtot"), segment: "padaria" });
  await page.goto("/compras/importar");
  const { readFileSync } = await import("node:fs");
  const extra = "<det nItem='3'><prod><xProd>Embalagem teste</xProd><qCom>1</qCom><vProd>12.00</vProd><indTot>0</indTot></prod></det>";
  const buffer = Buffer.from(readFileSync(XML, "utf8").replace("<total>", extra + "<total>"));
  await page.setInputFiles("input[name=xml]", { name: "teste.xml", mimeType: "application/xml", buffer });
  await page.getByRole("button", { name: "Ler a nota" }).click();
  await expect(page.getByText(/Embalagem teste/)).toBeVisible();
  await expect(page.getByText(/não entram automaticamente/)).toBeVisible();
  await expect(page.getByLabel(/Produto do item/)).toHaveCount(2);
  await expect(page.getByText("R$ 400,50")).toBeVisible();
});
