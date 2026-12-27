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
