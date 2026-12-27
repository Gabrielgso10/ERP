import { expect, test, type Page } from "@playwright/test";
import { openCashRegister, signup, uniqueEmail } from "./helpers";

const focusInside = (page: Page) => page.evaluate(() => !!document.activeElement?.closest("dialog[open]"));

test("celular: a gaveta do menu prende o foco, desativa o fundo e devolve o foco", async ({ page }) => {
  await signup(page, { company: "Padaria Teclado", name: "Dona Teste", email: uniqueEmail("teclado"), segment: "padaria" });
  await openCashRegister(page);
  await page.setViewportSize({ width: 390, height: 780 });
  await page.goto("/pdv");
  const trigger = page.getByRole("button", { name: "Abrir menu" });
  const drawer = page.getByRole("dialog", { name: "Menu" });

  await trigger.focus();
  await page.keyboard.press("Enter");
  await expect(drawer).toBeVisible();
  // O fundo sai da árvore de acessibilidade e do Tab. (O Tab pode passar pela barra do navegador, nunca pelo PDV.)
  const behind = () => page.evaluate(() => {
    const el = document.activeElement;
    return !!el && el !== document.body && !el.closest("dialog[open]");
  });
  expect(await focusInside(page)).toBe(true);
  for (const key of ["Tab", "Shift+Tab"]) {
    for (let i = 0; i < 26; i++) {
      await page.keyboard.press(key);
      expect(await behind()).toBe(false);
    }
  }
  await page.keyboard.press("Escape");
  await expect(drawer).toBeHidden();
  await expect(trigger).toBeFocused();

  // Clique fora fecha sem acionar o item que está atrás.
  await trigger.click();
  await expect(drawer).toBeVisible();
  await page.mouse.click(375, 400);
  await expect(drawer).toBeHidden();
  await expect(page.getByText("Nenhum item. Busque ou clique")).toBeAttached();

  // Navegar fecha a gaveta.
  await trigger.click();
  await drawer.getByRole("link", { name: "Vendas" }).click();
  await page.waitForURL("**/vendas");
  await expect(drawer).toBeHidden();

  // Girar para uma tela larga não deixa a página travada por uma gaveta invisível.
  await trigger.click();
  await expect(drawer).toBeVisible();
  await page.setViewportSize({ width: 1200, height: 780 });
  await page.getByRole("link", { name: "Nova venda" }).click();
  await page.waitForURL("**/pdv");
});

test("celular com menos movimento: gaveta e atalho do carrinho funcionam sem animação", async ({ page }) => {
  await signup(page, { company: "Padaria Calma", name: "Dona Teste", email: uniqueEmail("calma"), segment: "padaria" });
  await openCashRegister(page);
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.setViewportSize({ width: 390, height: 780 });
  await page.goto("/pdv");
  await page.getByRole("button", { name: "Abrir menu" }).click();
  await page.keyboard.press("Escape");
  await expect(page.getByRole("dialog", { name: "Menu" })).toBeHidden();

  await page.getByRole("button", { name: /Coxinha/ }).click();
  const jumped = await page.evaluate(() => {
    const before = scrollY;
    [...document.querySelectorAll("button")].find((b) => b.textContent === "Ver itens e pagar")!.click();
    return scrollY !== before;
  });
  expect(jumped).toBe(true);

  // O campo em foco não fica embaixo da barra fixa do total.
  await page.evaluate(() => scrollTo(0, 0));
  await page.getByLabel("Desconto (R$)").focus();
  const gap = await page.evaluate(() => {
    const bar = [...document.querySelectorAll("button")].find((b) => b.textContent === "Ver itens e pagar")!.parentElement!;
    return bar.getBoundingClientRect().top - document.activeElement!.getBoundingClientRect().bottom;
  });
  expect(gap).toBeGreaterThanOrEqual(0);
});

test("confirmação: foco seguro, Tab preso, Esc não envia e clique duplo envia uma vez", async ({ page }) => {
  await signup(page, { company: "Padaria Confirma", name: "Dona Teste", email: uniqueEmail("confirma"), segment: "padaria" });
  await openCashRegister(page);
  await page.fill("[name=counted]", "100,00");
  const submit = page.getByRole("button", { name: "Fechar caixa" });
  const dialog = page.getByRole("alertdialog");

  await submit.click();
  await expect(dialog.getByRole("button", { name: "Voltar" })).toBeFocused();
  for (let i = 0; i < 4; i++) {
    await page.keyboard.press("Tab");
    expect(await page.evaluate(() => !!document.activeElement?.closest("form"))).toBe(false);
  }
  await page.keyboard.press("Escape");
  await expect(dialog).toBeHidden();
  await expect(submit).toBeFocused();
  await expect(page.getByText(/caixa aberto/i).first()).toBeVisible();

  let posts = 0;
  page.on("request", (r) => r.method() === "POST" && posts++);
  await submit.click();
  await dialog.locator("[data-confirm]").dblclick();
  await expect(page.getByRole("heading", { name: "Fechamento de caixa" })).toBeVisible();
  expect(posts).toBe(1);
});
