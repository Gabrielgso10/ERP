import { expect, test, type Page } from "@playwright/test";
import { openCashRegister, signup, uniqueEmail } from "./helpers";

// Achado do planejamento: a conexão cai depois de a venda ser gravada; o PDV mostrava erro, esvaziava o
// carrinho e a venda refeita entrava em dobro (estoque baixado duas vezes).

/** A primeira chamada de "finalizar" chega ao servidor (a venda é gravada), mas a resposta se perde. */
async function dropFirstFinalize(page: Page) {
  const state = { dropped: false };
  await page.route("**/pdv", async (route) => {
    const req = route.request();
    if (state.dropped || req.method() !== "POST" || !req.headers()["next-action"] || !(req.postData() ?? "").includes("requestId")) {
      return route.continue();
    }
    state.dropped = true;
    await route.fetch();
    await route.abort("connectionreset");
  });
  return state;
}

async function startSale(page: Page, tag: string) {
  await signup(page, { company: `Padaria ${tag}`, name: "Dono", email: uniqueEmail(tag), segment: "padaria" });
  await openCashRegister(page);
  await page.goto("/pdv");
  await page.getByRole("button", { name: /^Pão francês/ }).first().click();
  await page.getByRole("button", { name: "+ Dinheiro" }).click();
}

async function salesInList(page: Page) {
  await page.goto("/vendas");
  return page.$$eval("a[href]", (as) => [...new Set(as.map((a) => a.getAttribute("href")!).filter((h) => /^\/vendas\/[0-9a-f-]{36}$/.test(h)))]);
}

test("resposta perdida ao finalizar: o carrinho fica e repetir não grava outra venda", async ({ page }) => {
  await startSale(page, "rede");
  const net = await dropFirstFinalize(page);
  await page.getByRole("button", { name: "Finalizar venda" }).click();
  await expect(page.getByText(/Sem resposta do servidor/)).toBeVisible();
  await expect(page.getByRole("button", { name: "Finalizar venda" })).toBeEnabled();

  await page.getByRole("button", { name: "Finalizar venda" }).click();
  await expect(page.getByText("Venda nº 1 registrada")).toBeVisible();
  await expect(page.getByText(/já tinha sido gravada na tentativa anterior/)).toBeVisible();
  expect(net.dropped).toBe(true);
  expect(await salesInList(page)).toHaveLength(1);
});

test("depois da resposta perdida, mudar a venda não grava outra: primeiro confere a anterior", async ({ page }) => {
  await startSale(page, "edicao");
  await dropFirstFinalize(page);
  await page.getByRole("button", { name: "Finalizar venda" }).click();
  await expect(page.getByText(/Sem resposta do servidor/)).toBeVisible();

  // Mudar só a observação e finalizar: recusado até conferir a tentativa anterior.
  await page.fill("[name=notes]", "mudou depois da queda");
  await page.getByRole("button", { name: "Finalizar venda" }).click();
  await expect(page.getByText(/Conferir a venda anterior” antes de mudar/)).toBeVisible();

  await page.getByRole("button", { name: "Conferir a venda anterior" }).click();
  await expect(page.getByText("Venda nº 1 registrada")).toBeVisible();
  await expect(page.getByText(/já tinha sido gravada na tentativa anterior/)).toBeVisible();
  expect(await salesInList(page)).toHaveLength(1);
});

test("depois da resposta perdida, recarregar a página avisa que a venda foi registrada", async ({ page }) => {
  await startSale(page, "recarga");
  await dropFirstFinalize(page);
  await page.getByRole("button", { name: "Finalizar venda" }).click();
  await expect(page.getByText(/Sem resposta do servidor/)).toBeVisible();

  await page.reload();
  await expect(page.getByText(/A venda nº 1, que tinha ficado sem resposta, foi registrada/)).toBeVisible();
  // O aviso é dado uma vez: o aparelho não guarda mais a tentativa.
  expect(await page.evaluate(() => localStorage.getItem("erp.pdv.tentativa-sem-resposta"))).toBeNull();
  expect(await salesInList(page)).toHaveLength(1);
});
