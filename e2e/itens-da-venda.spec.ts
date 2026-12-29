import { expect, test, type Page } from "@playwright/test";
import { Client } from "pg";
import { addItem, openCashRegister, signup, uniqueEmail } from "./helpers";

const NAMES = [
  "Perfume Flor de Lótus 100 ml", "Perfume Âmbar Noturno 50 ml", "Colônia Brisa do Mar 200 ml", "Body splash Baunilha",
  "Hidratante corporal Figo", "Sabonete líquido Lavanda", "Kit presente Madeiras do Oriente com perfume e loção pós-barba",
  "Desodorante Cítrico", "Óleo corporal Amêndoas", "Aromatizador de ambiente Bambu", "Vela perfumada Canela", "Miniatura Rosa 10 ml",
];

async function openPos(page: Page) {
  await signup(page, { company: "Loja Teste", name: "Dona Teste", email: uniqueEmail("itens"), segment: "comercio" });
  for (const [i, name] of NAMES.entries()) {
    await page.goto("/produtos/novo");
    await page.fill("[name=name]", name);
    await page.fill("[name=price]", `${20 + i * 15},90`);
    await page.getByRole("button", { name: /Salvar|Cadastrar/ }).first().click();
    await page.waitForURL(/\/produtos(\?|$)/);
  }
  await openCashRegister(page);
}

const tile = (page: Page, name: string) => page.locator("main button", { hasText: name }).first();
const line = (page: Page, name: string) => page.locator("#pdv-itens li", { hasText: name });

test("PDV: só a lista da venda fica na tela, e os produtos aparecem ao procurar", async ({ page }) => {
  await page.setViewportSize({ width: 1366, height: 768 });
  await openPos(page);
  await page.goto("/pdv");
  const list = page.locator("#pdv-itens");
  const search = page.locator("[name=search]");
  await expect(list).toBeInViewport({ ratio: 1 });
  await expect(tile(page, NAMES[0])).toHaveCount(0);

  for (const name of NAMES) {
    await addItem(page, name);
    await expect(page.getByLabel(`Quantidade de ${name}`)).toHaveValue("1");
    // O item que acabou de entrar aparece inteiro, sem a página rolar para mostrar.
    await expect.poll(() => line(page, name).evaluate((el) => {
      const row = el.getBoundingClientRect();
      const box = el.parentElement!.getBoundingClientRect();
      return row.top >= box.top - 1 && row.bottom <= box.bottom + 1;
    })).toBe(true);
  }
  await expect(page.locator("main button", { hasText: "est." })).toHaveCount(0);
  await expect(list).toBeInViewport({ ratio: 1 });
  await expect(list).toContainText("12 itens");
  expect(await page.evaluate(() => scrollY)).toBe(0);

  // Repetir um item do começo da lista traz a linha dele de volta à vista, com quantidade e total novos.
  await addItem(page, NAMES[0]);
  await expect(page.getByLabel(`Quantidade de ${NAMES[0]}`)).toHaveValue("2");
  await expect(line(page, NAMES[0])).toContainText(/R\$\s41,80/);
  await expect(line(page, NAMES[0])).toBeInViewport();

  // Muitos resultados ficam entre a busca e a lista, sem empurrar a lista para fora da tela.
  await search.fill("a");
  await expect(tile(page, "Vela perfumada")).toBeVisible();
  await expect(list).toBeInViewport({ ratio: 1 });
  await search.press("Escape");
  await expect(tile(page, "Vela perfumada")).toHaveCount(0);
  await search.fill("vela");
  await search.press("Enter");
  await expect(page.getByLabel("Quantidade de Vela perfumada Canela")).toHaveValue("2");

  await page.getByRole("button", { name: `Remover ${NAMES[1]}` }).click();
  await expect(line(page, NAMES[1])).toHaveCount(0);

  // Celular: a mesma venda, com a barra levando até o pagamento, e nada passando da largura.
  await page.setViewportSize({ width: 320, height: 640 });
  await page.getByRole("button", { name: "Ir para o pagamento" }).click();
  await expect(page.getByRole("button", { name: "+ Dinheiro" })).toBeInViewport();
  const long = line(page, NAMES[6]);
  await long.scrollIntoViewIfNeeded();
  const nameBox = (await long.getByText(NAMES[6]).boundingBox())!;
  const qtyBox = (await page.getByLabel(`Quantidade de ${NAMES[6]}`).boundingBox())!;
  expect(nameBox.width).toBeGreaterThan(150);
  expect(nameBox.y + nameBox.height).toBeLessThanOrEqual(qtyBox.y);
  await page.evaluate(() => scrollTo(0, 0));
  await addItem(page, NAMES[1]);
  await expect(page.getByLabel(`Quantidade de ${NAMES[1]}`)).toHaveValue("1");
  expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);
});

/** Conteúdo cortado ou vazando em cada célula e campo da lista (vazio = tudo à vista). */
const clipped = (page: Page) =>
  page.locator("#pdv-itens li").evaluateAll((rows) =>
    rows.flatMap((li) => [...li.querySelectorAll<HTMLElement>(":scope > *, input")])
      .filter((el) => el.offsetParent && el.scrollWidth > el.clientWidth && getComputedStyle(el).display !== "inline")
      .map((el) => `${el.tagName} ${el.getAttribute("aria-label") ?? el.textContent}: ${el.scrollWidth - el.clientWidth}px`));

test("PDV: peso com três casas e valor alto aparecem inteiros, e o teclado segue a ordem da tela", async ({ page }) => {
  await signup(page, { company: "Granel Teste", name: "Dona Teste", email: uniqueEmail("granel"), segment: "comercio" });
  for (const [name, price] of [["Queijo a granel", "24,90"], ["Essência rara", "12345,67"], ["Castanha", "89,90"]]) {
    await page.goto("/produtos/novo");
    await page.fill("[name=name]", name);
    await page.fill("[name=price]", price);
    await page.locator("[name=unit][value=KG]").check({ force: true });
    await page.getByRole("button", { name: /Salvar|Cadastrar/ }).first().click();
    await page.waitForURL(/\/produtos(\?|$)/);
  }
  await openCashRegister(page);
  await page.setViewportSize({ width: 1366, height: 768 });
  await page.goto("/pdv");
  for (const name of ["Queijo a granel", "Essência rara", "Castanha"]) await addItem(page, name);
  await page.getByLabel("Quantidade de Queijo a granel").fill("1,275");
  await page.getByLabel("Quantidade de Essência rara").fill("12,345");

  // Da busca, o Tab vai para o primeiro item da venda, que é o que aparece embaixo dela.
  const search = page.locator("[name=search]");
  await search.focus();
  await page.keyboard.press("Tab");
  await expect(page.getByLabel("Quantidade de Queijo a granel")).toBeFocused();
  // Procurando, os resultados vêm primeiro na tela e no Tab.
  await search.fill("castanha");
  await page.keyboard.press("Tab");
  await expect(tile(page, "Castanha")).toBeFocused();
  await search.fill("");

  for (const width of [1920, 1366, 1024, 820, 390, 360, 320]) {
    await page.setViewportSize({ width, height: 768 });
    expect(await clipped(page), `${width}px`).toEqual([]);
    expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth), `página em ${width}px`).toBeLessThanOrEqual(0);
  }

  await page.setViewportSize({ width: 1366, height: 768 });
  // Remover pelo teclado: o foco passa para a linha vizinha e, no fim, para a busca.
  await page.getByRole("button", { name: "Remover Essência rara" }).press("Enter");
  await expect(page.getByRole("button", { name: "Remover Castanha" })).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(page.getByRole("button", { name: "Remover Queijo a granel" })).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(search).toBeFocused();
});

test("PDV: nome exato vem primeiro, os demais resultados são alcançáveis e o pagamento aparece em tela baixa", async ({ page }) => {
  const email = uniqueEmail("cafe");
  await signup(page, { company: "Café Teste", name: "Dona Teste", email, segment: "comercio" });
  const db = new Client({ connectionString: process.env.DATABASE_URL });
  await db.connect();
  try {
    const { rows } = await db.query("select company_id from users where email = $1", [email]);
    await db.query(
      `insert into products (company_id, name, price_cents, stock_qty)
       select $1::uuid, 'Blend de café ' || lpad(i::text, 2, '0'), 1000, 10 from generate_series(1, 30) i union all select $1::uuid, 'Café', 500, 10`,
      [rows[0].company_id],
    );
  } finally {
    await db.end();
  }
  await openCashRegister(page);
  await page.goto("/pdv");
  const search = page.getByRole("textbox", { name: "Buscar produto ou serviço" });
  const found = page.locator("main button", { hasText: "est." });

  // Teclado: "Café" é o primeiro, mas Enter na busca não escolhe sozinho entre vários.
  await search.fill("3*cafe");
  await expect(found).toHaveCount(24);
  await expect(page.getByRole("status").filter({ hasText: "31 resultados, 24 à mostra" })).toHaveCount(1);
  await search.press("Enter");
  await expect(page.getByText(/Mais de um item encontrado/)).toBeVisible();
  await search.press("ArrowDown");
  await expect(found.first()).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(page.getByLabel("Quantidade de Café", { exact: true })).toHaveValue("3");

  // O último resultado: pelo teclado, passando por "Mostrar mais".
  await search.fill("cafe");
  const more = page.getByRole("button", { name: "Mostrar mais (7)" });
  await search.press("ArrowDown");
  for (let i = 0; i < 12 && !(await more.evaluate((el) => el === document.activeElement)); i++) await page.keyboard.press("ArrowDown");
  await expect(more).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(found).toHaveCount(31);
  await expect(found.nth(24)).toBeFocused();
  await found.last().click();
  await expect(page.getByLabel("Quantidade de Blend de café 30")).toHaveValue("1");
  // Outra busca volta a mostrar só o começo.
  await search.fill("caf");
  await expect(found).toHaveCount(24);

  // Tela baixa (teclado do celular aberto), com a busca aberta: o pagamento fica acima da barra do total.
  for (const [width, height] of [[320, 360], [360, 390], [360, 720]]) {
    await page.setViewportSize({ width, height });
    await page.evaluate(() => scrollTo(0, 0));
    const go = page.getByRole("button", { name: "Ir para o pagamento" });
    await go.click();
    await expect.poll(async () => {
      const pay = (await page.getByRole("button", { name: "+ Dinheiro" }).boundingBox())!;
      const bar = (await go.locator("xpath=..").boundingBox())!;
      return pay.y >= 0 && pay.y + pay.height <= bar.y;
    }, `${width}x${height}`).toBe(true);
  }
  await page.getByRole("button", { name: "+ Dinheiro" }).click();
  await expect(page.getByLabel("Valor", { exact: true })).toBeVisible();
});
