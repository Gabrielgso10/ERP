import { expect, test, type Page } from "@playwright/test";
import { Client } from "pg";
import { choose, login, openCashRegister, signup, uniqueEmail } from "./helpers";

const email = uniqueEmail("telas");

test.describe.configure({ mode: "serial" });

/** Padaria com cadastro grande: 180 produtos e 120 clientes a mais, direto no banco. */
async function fill() {
  const db = new Client({ connectionString: process.env.DATABASE_URL });
  await db.connect();
  try {
    const { rows } = await db.query("select company_id from users where email = $1", [email]);
    const company = rows[0].company_id;
    await db.query(
      `insert into products (company_id, name, price_cents, cost_cents, stock_qty, unit, barcode)
       select $1, 'Produto de teste com nome comprido ' || lpad(i::text, 3, '0'), 1000, 600, 10, 'UN', '2000000' || lpad(i::text, 6, '0')
       from generate_series(1, 180) i`,
      [company],
    );
    // Liga também o que a padaria não usa (agenda, serviços), para conferir essas telas.
    await db.query("update companies set modules = $2 where id = $1", [company, ["produtos", "compras", "producao", "servicos", "agenda", "financeiro", "relatorios", "crediario"]]);
    await db.query(`insert into customers (company_id, name, phone) select $1, 'Cliente ' || lpad(i::text, 3, '0'), '11999990000' from generate_series(1, 120) i`, [company]);
  } finally {
    await db.end();
  }
}

/** Nada pode passar da largura da tela: seria rolagem de lado na página inteira. */
async function fits(page: Page, path: string, width: number) {
  const extra = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  expect(extra, `${path} em ${width}px passa da tela`).toBeLessThanOrEqual(0);
}

const SCREENS = [
  "/painel", "/pdv", "/vendas", "/caixa", "/crediario", "/agenda", "/agenda/novo", "/agenda/folgas", "/agenda/folgas/nova", "/servicos", "/profissionais", "/producao", "/produtos", "/produtos/novo", "/clientes", "/estoque", "/estoque/movimentacoes",
  "/estoque/inventario", "/compras", "/compras/nova", "/compras/importar", "/fornecedores", "/financeiro", "/financeiro/nova", "/relatorios", "/relatorios/contador",
  "/notas", "/equipe", "/equipe/novo", "/equipe/funcoes", "/equipe/funcoes/nova", "/configuracoes", "/configuracoes/fiscal", "/aparelhos", "/conta",
];

test("cadastro grande: listas em páginas, com a busca e os totais do cadastro inteiro", async ({ page }) => {
  await signup(page, { company: "Padaria Telas", name: "Dono", email, segment: "padaria" });
  await fill();

  await page.goto("/produtos?q=comprido");
  await expect(page.locator("tbody tr")).toHaveCount(50);
  await page.getByRole("link", { name: "Próxima" }).click();
  await page.waitForURL(/pagina=2/);
  await expect(page.locator("tbody tr").first()).toContainText("comprido 051");
  await expect(page).toHaveURL(/q=comprido/);

  // Inventário: monta 100, mas filtra e lê código de barras de todos.
  await page.goto("/estoque/inventario");
  await expect(page.locator("tbody tr")).toHaveCount(100);
  await page.waitForLoadState("networkidle");
  await page.keyboard.type("2000000000180");
  await page.keyboard.press("Enter");
  const last = page.getByLabel("Contado de Produto de teste com nome comprido 180");
  await expect(last).toHaveValue("1");
  await expect(last).toBeFocused();
  await page.getByLabel("Filtrar produtos").fill("comprido 002");
  await page.getByLabel("Contado de Produto de teste com nome comprido 002").fill("4");
  // Quantidade inválida em linha escondida pelo filtro: depois da recusa ela aparece, com o erro e o que foi digitado.
  const wrong = page.getByLabel("Contado de Produto de teste com nome comprido 002");
  await wrong.fill("-4");
  await page.getByLabel("Filtrar produtos").fill("comprido 050");
  await expect(wrong).toBeHidden();
  await page.getByRole("button", { name: "Salvar contagem (2)" }).click();
  await page.getByRole("alertdialog").locator("[data-confirm]").click();
  await expect(page.getByText("Quantidade inválida")).toBeVisible();
  await expect(wrong).toHaveValue("-4");
  await expect(last).toHaveValue("1");
  await wrong.fill("4");
  await page.getByRole("button", { name: "Salvar contagem (2)" }).click();
  await page.getByRole("alertdialog").locator("[data-confirm]").click();
  await expect(page.getByText(/Contagem salva|ajustad/i).first()).toBeVisible();
  await page.goto("/estoque?q=comprido 180");
  await expect(page.locator("tbody tr").first()).toContainText("1 UN");
});

test("PDV: cliente escolhido pela busca vai para a venda", async ({ page }) => {
  await login(page, email);
  await page.waitForURL("**/painel**");
  await openCashRegister(page);
  await page.goto("/pdv");
  await page.locator("[name=search]").fill("comprido 180");
  await expect(page.locator("main button", { hasText: "comprido 180" })).toContainText(/est\. \d+ UN/);
  await page.keyboard.press("Enter");
  await expect(page.getByLabel("Quantidade de Produto de teste com nome comprido 180")).toHaveValue("1");
  await choose(page.getByRole("combobox", { name: /cliente/i }), "cliente 119");
  await page.getByRole("button", { name: "+ Pix" }).click();
  await page.getByRole("button", { name: /Finalizar/ }).click();
  await expect(page.getByText(/Venda nº 1 registrada/)).toBeVisible();
  await page.goto("/vendas");
  await expect(page.getByText("Cliente 119").first()).toBeVisible();
});

for (const [width, height] of [[320, 568], [390, 844], [820, 1180], [1024, 768], [1920, 1080]]) {
  test(`as telas cabem em ${width}x${height}`, async ({ page }) => {
    await page.setViewportSize({ width, height });
    await login(page, email);
    await page.waitForURL("**/painel**");
    for (const path of SCREENS) {
      await page.goto(path);
      await expect(page.locator("main h1").first(), path).toBeVisible();
      await expect(page, path).toHaveURL(new RegExp(`${path}(\\?|$)`));
      await fits(page, path, width);
    }
  });
}

test("campo de busca: teclado e leitor de tela", async ({ page }) => {
  await login(page, email);
  await page.waitForURL("**/painel**");
  await page.goto("/pdv");
  const field = page.getByRole("combobox", { name: /cliente/i });
  await field.focus();
  await expect(field).toHaveAttribute("aria-expanded", "false");
  await page.keyboard.type("cliente 11");
  const options = page.getByRole("option");
  await expect(options).toHaveCount(10);
  await expect(field).toHaveAttribute("aria-expanded", "true");
  await expect(page.getByRole("status").filter({ hasText: "10 opções" })).toHaveCount(1);
  await page.keyboard.press("ArrowDown");
  // A opção anunciada é a que o Enter escolhe.
  const active = await field.getAttribute("aria-activedescendant");
  await expect(options.nth(1)).toHaveId(active!);
  await page.keyboard.press("Enter");
  await expect(field).toHaveValue("Cliente 111");
  await expect(field).toHaveAttribute("aria-expanded", "false");
  await field.fill("ninguém");
  await expect(page.getByRole("status").filter({ hasText: "Nada encontrado" })).toHaveCount(1);
  await page.keyboard.press("Escape");
  await expect(field).toHaveValue("Cliente 111");
});

test("a busca dos campos exige login", async ({ request }) => {
  for (const kind of ["clientes", "produtos"]) {
    const res = await request.get(`/busca/${kind}?q=a`, { maxRedirects: 0 });
    expect([302, 303, 307, 401]).toContain(res.status());
  }
});
