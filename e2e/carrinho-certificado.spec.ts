import { expect, test, type Page } from "@playwright/test";
import { Client } from "pg";
import { createMember, login, logout, openCashRegister, PASSWORD, signup, uniqueEmail } from "./helpers";

async function startCart(page: Page, tag: string) {
  const email = uniqueEmail(tag);
  await signup(page, { company: `Padaria ${tag}`, name: "Dono", email, segment: "padaria" });
  await openCashRegister(page);
  await page.goto("/pdv");
  await page.getByRole("button", { name: /^Pão francês/ }).first().click();
  await page.getByLabel("Quantidade de Pão francês").fill("3");
  await page.getByRole("button", { name: "+ Dinheiro" }).click();
  return email;
}

async function salesInList(page: Page) {
  await page.goto("/vendas");
  return page.$$eval("a[href]", (as) => [...new Set(as.map((a) => a.getAttribute("href")!).filter((h) => /^\/vendas\/[0-9a-f-]{36}$/.test(h)))]);
}

test("F5 no meio da venda: o carrinho volta, sem guardar a observação", async ({ page }) => {
  await startCart(page, "f5");
  await page.fill("[name=notes]", "entregar na portaria");
  await page.reload();
  await expect(page.getByText(/O carrinho foi recuperado/)).toBeVisible();
  await expect(page.getByText(/Escolha de novo a observação/)).toBeVisible();
  // Um segundo F5 antes de preencher de novo ainda lembra que faltava a observação.
  await page.reload();
  await expect(page.getByText(/Escolha de novo a observação/)).toBeVisible();
  await expect(page.getByLabel("Quantidade de Pão francês")).toHaveValue("3");
  await expect(page.locator("[name=notes]")).toHaveValue("");
  // Nada pessoal no navegador: a observação não foi gravada.
  const stored = await page.evaluate(() => Object.keys(sessionStorage).map((k) => sessionStorage.getItem(k)).join(""));
  expect(stored).not.toContain("portaria");

  await page.getByRole("button", { name: "Finalizar venda" }).click();
  await expect(page.getByText("Venda nº 1 registrada")).toBeVisible();
  // Venda feita: o rascunho some e um novo F5 começa vazio.
  await page.goto("/pdv");
  await expect(page.getByText(/O carrinho foi recuperado/)).toHaveCount(0);
  await expect(page.getByLabel("Quantidade de Pão francês")).toHaveCount(0);
});

test("carrinho enviado e registrado antes do F5 não volta para ser cobrado de novo", async ({ page }) => {
  await startCart(page, "f5enviado");
  // A venda chega ao servidor, mas a resposta se perde.
  let dropped = false;
  await page.route("**/pdv", async (route) => {
    const req = route.request();
    if (dropped || req.method() !== "POST" || !req.headers()["next-action"] || !(req.postData() ?? "").includes("requestId")) return route.continue();
    dropped = true;
    await route.fetch();
    await route.abort("connectionreset");
  });
  await page.getByRole("button", { name: "Finalizar venda" }).click();
  await expect(page.getByText(/Sem resposta do servidor/)).toBeVisible();
  await page.unroute("**/pdv");

  await page.reload();
  // Enquanto confere, o carrinho recuperado fica travado: nada novo entra para sumir depois.
  await expect(page.getByText(/Conferindo se a venda deste carrinho já foi registrada/)).toBeVisible();
  await expect(page.getByLabel("Quantidade de Pão francês")).toBeDisabled();
  await page.getByRole("button", { name: /^Pão francês/ }).first().click();
  await expect(page.getByText(/Aguarde a conferência da venda anterior/)).toBeVisible();
  await expect(page.getByLabel("Quantidade de Pão francês")).toHaveValue("3");
  await expect(page.getByText(/A venda nº 1, que tinha ficado sem resposta, foi registrada/)).toBeVisible({ timeout: 15_000 });
  await expect(page.getByLabel("Quantidade de Pão francês")).toHaveCount(0);
  expect(await salesInList(page)).toHaveLength(1);
});

test("carrinho enviado que não chegou volta depois do F5 e é vendido uma vez", async ({ page }) => {
  await startCart(page, "f5perdido");
  let held = false;
  await page.route("**/pdv", async (route) => {
    const req = route.request();
    if (held || req.method() !== "POST" || !req.headers()["next-action"] || !(req.postData() ?? "").includes("requestId")) return route.continue();
    held = true;
    await route.abort("connectionreset");
  });
  await page.getByRole("button", { name: "Finalizar venda" }).click();
  await expect(page.getByText(/Sem resposta do servidor/)).toBeVisible();
  await page.unroute("**/pdv");

  await page.reload();
  await expect(page.getByText(/não chegou a ser registrada/)).toBeVisible({ timeout: 15_000 });
  await expect(page.getByLabel("Quantidade de Pão francês")).toHaveValue("3");
  await page.getByRole("button", { name: "Finalizar venda" }).click();
  await expect(page.getByText("Venda nº 1 registrada")).toBeVisible();
  expect(await salesInList(page)).toHaveLength(1);
});

test("aba duplicada com o mesmo carrinho: finalizar nas duas grava uma venda só", async ({ page, context }) => {
  await startCart(page, "duplicada");
  // Aba aberta a partir desta (herda o sessionStorage, como "duplicar aba").
  const [copy] = await Promise.all([context.waitForEvent("page"), page.evaluate(() => window.open(location.href))]);
  await copy.waitForLoadState();
  await expect(copy.getByText(/O carrinho foi recuperado/)).toBeVisible();
  await expect(copy.getByLabel("Quantidade de Pão francês")).toHaveValue("3");

  await page.getByRole("button", { name: "Finalizar venda" }).click();
  await expect(page.getByText("Venda nº 1 registrada")).toBeVisible();
  await copy.getByRole("button", { name: "Finalizar venda" }).click();
  await expect(copy.getByText("Venda nº 1 registrada")).toBeVisible();
  await expect(copy.getByText(/já tinha sido gravada na tentativa anterior/)).toBeVisible();
  expect(await salesInList(copy)).toHaveLength(1);

  // Compra igual de propósito depois disso é outra venda.
  await page.getByRole("button", { name: "Nova venda" }).click();
  await page.getByRole("button", { name: /^Pão francês/ }).first().click();
  await page.getByRole("button", { name: "+ Dinheiro" }).click();
  await page.getByRole("button", { name: "Finalizar venda" }).click();
  await expect(page.getByText("Venda nº 2 registrada")).toBeVisible();
  expect(await salesInList(page)).toHaveLength(2);
});

test("painel avisa o vencimento do certificado", async ({ page }) => {
  const email = uniqueEmail("cert");
  await signup(page, { company: "Padaria Certificado", name: "Dono", email, segment: "padaria" });
  const db = new Client({ connectionString: process.env.DATABASE_URL });
  await db.connect();
  try {
    const { company_id } = (await db.query("select company_id from users where email = $1", [email])).rows[0];
    const set = (days: number) =>
      db.query(
        `insert into fiscal_settings (company_id, cert_valid_to) values ($1, now() + make_interval(days => $2))
         on conflict (company_id) do update set cert_valid_to = excluded.cert_valid_to`,
        [company_id, days],
      );
    await set(40);
    await page.goto("/painel");
    await expect(page.getByText(/Certificado digital:/)).toHaveCount(0);
    await set(10);
    await page.reload();
    await expect(page.getByText(/O certificado digital vence em 10 dias/)).toBeVisible();
    await expect(page.getByRole("link", { name: "Enviar o certificado novo" })).toHaveAttribute("href", "/configuracoes/fiscal");
    await set(-2);
    await page.reload();
    await expect(page.getByRole("alert").filter({ hasText: /O certificado digital venceu em/ })).toBeVisible();

    // Quem só consulta não recebe o aviso; quem vende recebe, com "avise o administrador".
    const viewer = uniqueEmail("cert-consulta");
    const seller = uniqueEmail("cert-caixa");
    await createMember(page, { name: "Só Consulta", email: viewer }, "Consulta", ["consulta"]);
    await createMember(page, { name: "Caixa", email: seller }, "Caixa", ["vender"]);
    for (const [who, sees] of [[viewer, false], [seller, true]] as const) {
      await logout(page);
      await login(page, who, "provisoria1");
      await page.waitForURL("**/trocar-senha");
      await page.fill("[name=current]", "provisoria1");
      await page.fill("[name=password]", PASSWORD);
      await page.fill("[name=confirm]", PASSWORD);
      await page.getByRole("button", { name: "Criar senha e entrar" }).click();
      await page.waitForURL("**/painel");
      await expect(page.getByText(/O certificado digital venceu em/)).toHaveCount(sees ? 1 : 0);
      if (sees) await expect(page.getByText(/Avise o administrador/).first()).toBeVisible();
    }
  } finally {
    await db.end();
  }
});
