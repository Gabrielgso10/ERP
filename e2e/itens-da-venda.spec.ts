import { expect, test, type Page } from "@playwright/test";
import { openCashRegister, signup, uniqueEmail } from "./helpers";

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

test("PDV: os itens da venda ficam sempre à vista e a grade não anda a cada item", async ({ page }) => {
  await page.setViewportSize({ width: 1366, height: 768 });
  await openPos(page);
  await page.goto("/pdv");
  const list = page.locator("#pdv-itens");
  await expect(list).toBeInViewport({ ratio: 1 });
  // Distância até a busca, e não até o alto da janela: a tela ainda pode estar na animação de entrada.
  const offset = () => tile(page, NAMES[0]).evaluate((el) => el.getBoundingClientRect().top - document.querySelector("[name=search]")!.getBoundingClientRect().top);
  const before = await offset();

  for (const name of NAMES) {
    await tile(page, name).click();
    await expect(page.getByLabel(`Quantidade de ${name}`)).toHaveValue("1");
    // O item que acabou de entrar aparece inteiro, sem a página rolar para mostrar.
    await expect.poll(() => line(page, name).evaluate((el) => {
      const row = el.getBoundingClientRect();
      const box = el.parentElement!.getBoundingClientRect();
      return row.top >= box.top - 1 && row.bottom <= box.bottom + 1;
    })).toBe(true);
  }
  expect(await offset()).toBeCloseTo(before, 0);
  await page.evaluate(() => scrollTo(0, 0));
  await expect(list).toBeInViewport({ ratio: 1 });
  await expect(list).toContainText("12 itens");

  // Repetir um item do começo da lista traz a linha dele de volta à vista, com quantidade e total novos.
  await tile(page, NAMES[0]).click();
  await expect(page.getByLabel(`Quantidade de ${NAMES[0]}`)).toHaveValue("2");
  await expect(line(page, NAMES[0])).toContainText(/R\$\s41,80/);
  await expect(line(page, NAMES[0])).toBeInViewport();

  // Procurando pelo nome, o resultado aparece entre a busca e a lista.
  await page.locator("[name=search]").fill("vela");
  const found = (await tile(page, "Vela perfumada").boundingBox())!;
  expect(found.y).toBeLessThan((await list.boundingBox())!.y);
  await page.keyboard.press("Enter");
  await expect(page.getByLabel("Quantidade de Vela perfumada Canela")).toHaveValue("2");

  await page.getByRole("button", { name: `Remover ${NAMES[1]}` }).click();
  await expect(line(page, NAMES[1])).toHaveCount(0);

  // Celular: a mesma venda, com a barra levando até os itens, e nada passando da largura.
  await page.setViewportSize({ width: 320, height: 640 });
  await page.getByRole("button", { name: "Ver itens e pagar" }).click();
  await expect(list.getByRole("heading", { name: "Itens da venda" })).toBeInViewport();
  const long = line(page, NAMES[6]);
  await long.scrollIntoViewIfNeeded();
  const nameBox = (await long.getByText(NAMES[6]).boundingBox())!;
  const qtyBox = (await page.getByLabel(`Quantidade de ${NAMES[6]}`).boundingBox())!;
  expect(nameBox.width).toBeGreaterThan(150);
  expect(nameBox.y + nameBox.height).toBeLessThanOrEqual(qtyBox.y);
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
  for (const name of ["Queijo a granel", "Essência rara", "Castanha"]) await tile(page, name).click();
  await page.getByLabel("Quantidade de Queijo a granel").fill("1,275");
  await page.getByLabel("Quantidade de Essência rara").fill("12,345");

  // Antes de mudar a largura: logo depois da mudança a ordem ainda pode ser a do celular.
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

  // De volta ao computador, a lista volta a vir antes da grade no documento.
  await page.setViewportSize({ width: 1366, height: 768 });
  await expect.poll(() => page.locator("#pdv-itens").evaluate((list) => {
    const first = [...document.querySelectorAll("main button")].find((b) => !list.contains(b) && b.textContent?.includes("Castanha"));
    return !!first && !!(list.compareDocumentPosition(first) & Node.DOCUMENT_POSITION_FOLLOWING);
  })).toBe(true);

  // Remover pelo teclado: o foco passa para a linha vizinha e, no fim, para a busca.
  await page.getByRole("button", { name: "Remover Essência rara" }).press("Enter");
  await expect(page.getByRole("button", { name: "Remover Castanha" })).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(page.getByRole("button", { name: "Remover Queijo a granel" })).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(search).toBeFocused();
});
