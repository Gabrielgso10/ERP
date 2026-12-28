import { expect, test } from "@playwright/test";
import { acceptConfirm, openCashRegister, signup, uniqueEmail } from "./helpers";

// Roteiro do teste no Windows: sangria maior que a gaveta e sangria digitada errado.
test("caixa: recusa sangria acima da gaveta e desfaz sangria errada", async ({ page }) => {
  await signup(page, { company: "Padaria Sangria", name: "Dono", email: uniqueEmail("sangria"), segment: "padaria" });
  await openCashRegister(page);

  const form = page.locator("form", { has: page.getByRole("button", { name: "Registrar" }) });
  const registrar = async (tipo: string, valor: string) => {
    await form.locator("[name=type]").selectOption(tipo);
    await form.locator("[name=amount]").fill(valor);
    await form.getByRole("button", { name: "Registrar" }).click();
  };

  await registrar("sangria", "5000,00");
  await expect(page.getByText(/maior que o dinheiro esperado na gaveta \(R\$\s100,00\)/).first()).toBeVisible();

  await registrar("sangria", "50,00");
  await expect(page.getByText("Sangria registrada.")).toBeVisible();
  await expect(page.getByText(/Esperado: R\$\s50,00/)).toBeVisible();

  await page.getByRole("button", { name: /Desfazer a sangria de R\$\s50,00/ }).click();
  await acceptConfirm(page);
  await expect(page.getByText("desfeito", { exact: true })).toBeVisible();
  await expect(page.getByText(/Esperado: R\$\s100,00/)).toBeVisible();
  await expect(page.getByRole("button", { name: /Desfazer a sangria/ })).toHaveCount(0);
});
