import { expect, test } from "@playwright/test";
import { acceptConfirm, openCashRegister, signup, uniqueEmail } from "./helpers";

// Achados do teste no Windows: motivo apagado na recusa e sinal de menos separado do valor.
test("cancelamento recusado mantém o motivo digitado", async ({ page }) => {
  await signup(page, { company: "Padaria Motivo", name: "Dono", email: uniqueEmail("motivo"), segment: "padaria" });
  await openCashRegister(page);
  await page.goto("/pdv");
  await page.getByRole("button", { name: /^Pão francês/ }).first().click();
  await page.getByRole("button", { name: "+ Dinheiro" }).click();
  await page.getByRole("button", { name: "Finalizar venda" }).click();
  await page.getByRole("link", { name: "Ver venda" }).click();
  await page.waitForURL("**/vendas/*");
  const sale = page.url();

  // A sangria leva o troco inicial: não sobra dinheiro para devolver a venda.
  await page.goto("/caixa");
  const form = page.locator("form", { has: page.getByRole("button", { name: "Registrar" }) });
  await form.locator("[name=type]").selectOption("sangria");
  await form.locator("[name=amount]").fill("100,00");
  await form.getByRole("button", { name: "Registrar" }).click();
  await expect(page.getByText("Sangria registrada.")).toBeVisible();
  const expected = await page.getByText(/Esperado: R\$/).innerText();
  const rest = expected.match(/R\$\s([\d.,]+)/)![1];
  await form.locator("[name=type]").selectOption("sangria");
  await form.locator("[name=amount]").fill(rest);
  await form.getByRole("button", { name: "Registrar" }).click();
  await expect(page.getByText(/Esperado: R\$\s0,00/)).toBeVisible();

  await page.goto(sale);
  await page.fill("[name=reason]", "Cliente desistiu da compra");
  await page.getByRole("button", { name: "Cancelar venda" }).click();
  await acceptConfirm(page);
  await expect(page.getByText(/na gaveta para devolver/)).toBeVisible();
  await expect(page.locator("[name=reason]")).toHaveValue("Cliente desistiu da compra");
});

test("painel: valor negativo não se separa do sinal de menos", async ({ page }) => {
  await signup(page, { company: "Padaria Menos", name: "Dono", email: uniqueEmail("menos"), segment: "padaria" });
  await page.goto("/financeiro/nova?tipo=pagar");
  await page.fill("input[name=description]", "Aluguel");
  await page.fill("[name=amount]", "12.345,67");
  await page.getByRole("button", { name: "Salvar" }).click();
  await page.waitForURL((u) => !u.pathname.endsWith("/nova"));
  const value = page.getByText(/^-R\$\s12\.345,67$/).locator("visible=true").first();
  for (const width of [1280, 1024, 390]) {
    await page.setViewportSize({ width, height: 900 });
    await page.goto("/painel");
    await expect(value).toBeVisible();
    // Um retângulo por linha ocupada: 1 = sinal e valor juntos.
    expect(await value.evaluate((el) => el.getClientRects().length), `largura ${width}`).toBe(1);
  }
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.screenshot({ path: test.info().outputPath("painel.png"), fullPage: true });
});
