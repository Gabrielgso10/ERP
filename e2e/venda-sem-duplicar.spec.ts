import { expect, test } from "@playwright/test";
import { openCashRegister, signup, uniqueEmail } from "./helpers";

// Achado do planejamento: a conexão cai depois de a venda ser gravada; o PDV mostrava erro, esvaziava o
// carrinho e a venda refeita entrava em dobro (estoque baixado duas vezes).
test("resposta perdida ao finalizar: o carrinho fica e repetir não grava outra venda", async ({ page }) => {
  await signup(page, { company: "Padaria Rede", name: "Dono", email: uniqueEmail("rede"), segment: "padaria" });
  await openCashRegister(page);
  await page.goto("/pdv");
  await page.getByRole("button", { name: /^Pão francês/ }).first().click();
  await page.getByRole("button", { name: "+ Dinheiro" }).click();

  // A primeira chamada de "finalizar" chega ao servidor (a venda é gravada), mas a resposta se perde.
  let dropped = false;
  await page.route("**/pdv", async (route) => {
    const req = route.request();
    if (dropped || req.method() !== "POST" || !req.headers()["next-action"]) return route.continue();
    dropped = true;
    await route.fetch();
    await route.abort("connectionreset");
  });

  await page.getByRole("button", { name: "Finalizar venda" }).click();
  await expect(page.getByText(/Sem resposta do servidor/)).toBeVisible();
  // O carrinho continua: dá para finalizar de novo sem digitar nada.
  await expect(page.getByRole("button", { name: "Finalizar venda" })).toBeEnabled();

  await page.getByRole("button", { name: "Finalizar venda" }).click();
  await expect(page.getByText("Venda nº 1 registrada")).toBeVisible();
  await expect(page.getByText(/já tinha sido gravada na tentativa anterior/)).toBeVisible();
  expect(dropped).toBe(true);

  // Só uma venda na lista.
  await page.goto("/vendas");
  const sales = await page.$$eval("a[href]", (as) =>
    [...new Set(as.map((a) => a.getAttribute("href")!).filter((h) => /^\/vendas\/[0-9a-f-]{36}$/.test(h)))],
  );
  expect(sales).toHaveLength(1);
});
