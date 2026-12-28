import { expect, test, type Page } from "@playwright/test";
import { createMember, login, logout, openCashRegister, PASSWORD, signup, uniqueEmail } from "./helpers";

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
  const email = uniqueEmail(tag);
  await signup(page, { company: `Padaria ${tag}`, name: "Dono", email, segment: "padaria" });
  await openCashRegister(page);
  await fillCart(page);
  return email;
}

async function fillCart(page: Page) {
  await page.goto("/pdv");
  await page.getByRole("button", { name: /^Pão francês/ }).first().click();
  await page.getByRole("button", { name: "+ Dinheiro" }).click();
}

/** Chamada de "finalizar" (leva o pedido) e de "conferir" (só a chave) são ações do servidor na rota /pdv. */
const isFinalize = (body: string) => body.includes("requestId");
const isAction = (route: { request(): { method(): string; headers(): Record<string, string> } }) =>
  route.request().method() === "POST" && Boolean(route.request().headers()["next-action"]);

/** Chaves de tentativa guardadas no aparelho (uma por operador). */
const pendingKeys = (page: Page) => page.evaluate(() => Object.keys(localStorage).filter((k) => k.startsWith("erp.pdv.tentativa")));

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
  await expect(page.getByText(/A venda nº 1, que tinha ficado sem resposta, foi registrada/)).toBeVisible({ timeout: 15_000 });
  // O aviso é dado uma vez: o aparelho não guarda mais a tentativa.
  expect(await pendingKeys(page)).toEqual([]);
  expect(await salesInList(page)).toHaveLength(1);
});

test("recarregar durante o envio: o pedido que chega depois da conferência é recusado", async ({ page }) => {
  await startSale(page, "envio");
  // O pedido de finalizar fica preso no caminho (não chega ao servidor) e a página recarrega no meio.
  let held: { url: string; headers: Record<string, string>; body: string } | null = null;
  await page.route("**/pdv", async (route) => {
    if (!isAction(route) || !isFinalize(route.request().postData() ?? "") || held) return route.continue();
    held = { url: route.request().url(), headers: await route.request().allHeaders(), body: route.request().postData() ?? "" };
    await route.abort("connectionreset");
  });
  await page.getByRole("button", { name: "Finalizar venda" }).click();
  await expect.poll(() => held !== null).toBe(true);
  expect(await pendingKeys(page)).toHaveLength(1);
  await page.unroute("**/pdv");

  await page.reload();
  // Tentativa recente espera alguns segundos (pode ser de outra aba enviando) antes de ser conferida.
  await expect(page.getByRole("button", { name: /Conferindo a venda anterior/ })).toBeVisible();
  await expect(page.getByText(/não chegou a ser registrada/)).toBeVisible({ timeout: 15_000 });
  // O pedido original chega agora ao servidor, atrasado: a chave já foi descartada, nada é gravado.
  const late = await page.request.post(held!.url, { headers: held!.headers, data: held!.body });
  expect(await late.text()).toContain("descartada");
  expect(await salesInList(page)).toHaveLength(0);

  // Venda feita de novo, normalmente.
  await fillCart(page);
  await page.getByRole("button", { name: "Finalizar venda" }).click();
  await expect(page.getByText("Venda nº 1 registrada")).toBeVisible();
  expect(await salesInList(page)).toHaveLength(1);
});

test("conferência sem conexão: o PDV continua bloqueado até ter o desfecho", async ({ page }) => {
  await startSale(page, "semconsulta");
  await dropFirstFinalize(page);
  await page.getByRole("button", { name: "Finalizar venda" }).click();
  await expect(page.getByText(/Sem resposta do servidor/)).toBeVisible();
  await page.unroute("**/pdv");

  // Ao reabrir, a conferência também falha.
  await page.route("**/pdv", (route) => (isAction(route) && !isFinalize(route.request().postData() ?? "") ? route.abort("connectionreset") : route.continue()));
  await page.reload();
  await expect(page.getByText(/Sem conexão para conferir a venda anterior/)).toBeVisible({ timeout: 15_000 });
  // O carrinho recuperado (já enviado) fica travado, e finalizar continua recusado até ter o desfecho.
  await page.getByRole("button", { name: /^Pão francês/ }).first().click();
  await expect(page.getByText(/Aguarde a conferência da venda anterior/)).toBeVisible();
  await expect(page.getByRole("button", { name: "+ Dinheiro" })).toBeDisabled();
  await page.getByRole("button", { name: "Finalizar venda" }).click();
  await expect(page.getByText(/Ainda não deu para saber se a venda anterior foi registrada/)).toBeVisible();
  expect(await pendingKeys(page)).toHaveLength(1);

  // A conexão volta: conferir dá o desfecho, e nada foi gravado em dobro.
  await page.unroute("**/pdv");
  await page.getByRole("button", { name: "Conferir a venda anterior" }).click();
  await expect(page.getByText(/A venda nº 1, que tinha ficado sem resposta, foi registrada/)).toBeVisible();
  // O carrinho era dessa venda: some em vez de ser cobrado de novo.
  await expect(page.getByLabel("Quantidade de Pão francês")).toHaveCount(0);
  expect(await pendingKeys(page)).toEqual([]);
  expect(await salesInList(page)).toHaveLength(1);
});

test("troca de operador no meio: a pendência fica com quem começou a venda", async ({ page }) => {
  const owner = await startSale(page, "troca");
  const cashier = uniqueEmail("troca-caixa");
  await dropFirstFinalize(page);
  await page.getByRole("button", { name: "Finalizar venda" }).click();
  await expect(page.getByText(/Sem resposta do servidor/)).toBeVisible();
  await page.unroute("**/pdv");
  await createMember(page, { name: "Caixa Dois", email: cashier }, "Caixa", ["vender", "caixa"]);

  // Outra pessoa entra no mesmo aparelho: vende sem herdar nem apagar a pendência de quem saiu.
  await logout(page);
  await login(page, cashier, "provisoria1");
  await page.waitForURL("**/trocar-senha");
  await page.fill("[name=current]", "provisoria1");
  await page.fill("[name=password]", PASSWORD);
  await page.fill("[name=confirm]", PASSWORD);
  await page.getByRole("button", { name: "Criar senha e entrar" }).click();
  await page.waitForURL("**/painel");
  await fillCart(page);
  await expect(page.getByRole("button", { name: "Conferir a venda anterior" })).toHaveCount(0);
  await page.getByRole("button", { name: "Finalizar venda" }).click();
  await expect(page.getByText("Venda nº 2 registrada")).toBeVisible();
  expect(await pendingKeys(page)).toHaveLength(1);

  // Quem começou volta: recebe o desfecho da própria tentativa.
  await logout(page);
  await login(page, owner);
  await page.waitForURL("**/painel");
  await page.goto("/pdv");
  await expect(page.getByText(/A venda nº 1, que tinha ficado sem resposta, foi registrada/)).toBeVisible();
  expect(await pendingKeys(page)).toEqual([]);
  expect(await salesInList(page)).toHaveLength(2);
});

test("duas compras iguais de propósito gravam duas vendas", async ({ page }) => {
  await startSale(page, "iguais");
  await page.getByRole("button", { name: "Finalizar venda" }).click();
  await expect(page.getByText("Venda nº 1 registrada")).toBeVisible();
  await page.getByRole("button", { name: "Nova venda" }).click();
  await page.getByRole("button", { name: /^Pão francês/ }).first().click();
  await page.getByRole("button", { name: "+ Dinheiro" }).click();
  await page.getByRole("button", { name: "Finalizar venda" }).click();
  await expect(page.getByText("Venda nº 2 registrada")).toBeVisible();
  expect(await salesInList(page)).toHaveLength(2);
});

test("duas abas do mesmo operador: a venda de uma não apaga a pendência da outra", async ({ page, context }) => {
  await startSale(page, "abas");
  await dropFirstFinalize(page);
  await page.getByRole("button", { name: "Finalizar venda" }).click();
  await expect(page.getByText(/Sem resposta do servidor/)).toBeVisible();
  await page.unroute("**/pdv");
  expect(await pendingKeys(page)).toHaveLength(1);

  // Segunda aba, mesma pessoa: começa bloqueada pela pendência da primeira e confere sozinha.
  const tab = await context.newPage();
  await fillCart(tab);
  await expect(tab.getByText(/A venda nº 1, que tinha ficado sem resposta, foi registrada/)).toBeVisible({ timeout: 15_000 });
  await tab.getByRole("button", { name: "Finalizar venda" }).click();
  await expect(tab.getByText("Venda nº 2 registrada")).toBeVisible();
  expect(await pendingKeys(tab)).toEqual([]);

  // A primeira aba, ao conferir, recebe a própria venda (nº 1), sem gravar outra.
  await page.getByRole("button", { name: "Conferir a venda anterior" }).click();
  await expect(page.getByText("Venda nº 1 registrada")).toBeVisible();
  expect(await salesInList(page)).toHaveLength(2);
});

test("duas abas com respostas em ordem inversa: cada uma tira só a própria pendência", async ({ page, context }) => {
  await startSale(page, "inversa");
  const tab = await context.newPage();
  await fillCart(tab);

  // A resposta da primeira aba fica segura até a segunda terminar.
  let open!: () => void;
  const gate = new Promise<void>((r) => (open = r));
  let reached = false;
  await page.route("**/pdv", async (route) => {
    if (!isAction(route) || !isFinalize(route.request().postData() ?? "")) return route.continue();
    const response = await route.fetch();
    reached = true;
    await gate;
    await route.fulfill({ response });
  });
  await page.getByRole("button", { name: "Finalizar venda" }).click();
  await expect.poll(() => reached).toBe(true);
  expect(await pendingKeys(page)).toHaveLength(1);

  await tab.getByRole("button", { name: "Finalizar venda" }).click();
  await expect(tab.getByText("Venda nº 2 registrada")).toBeVisible();
  // A venda da segunda aba terminou primeiro e não levou junto a pendência da primeira.
  expect(await pendingKeys(tab)).toHaveLength(1);

  open();
  await expect(page.getByText("Venda nº 1 registrada")).toBeVisible();
  expect(await pendingKeys(page)).toEqual([]);
  await tab.reload();
  await expect(tab.getByRole("button", { name: "Conferir a venda anterior" })).toHaveCount(0);
  expect(await salesInList(tab)).toHaveLength(2);
});
