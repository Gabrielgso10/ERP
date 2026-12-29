import { expect, type Locator, type Page } from "@playwright/test";
// Também usado pelos testes unitários, que não podem importar de e2e/ (a pasta fica fora da imagem Docker).
export { selfSignedPfx } from "../tests/support/certificado";

export const PASSWORD = "balcao-7421";

export function uniqueEmail(prefix: string) {
  return `${prefix}-${Date.now()}-${Math.floor(Math.random() * 1e6)}@teste.com`;
}

export async function signup(page: Page, opts: { company: string; name: string; email: string; segment: string }) {
  await page.goto("/cadastro");
  await page.fill("[name=companyName]", opts.company);
  await page.fill("[name=name]", opts.name);
  await page.fill("[name=email]", opts.email);
  await page.fill("[name=password]", PASSWORD);
  await page.getByRole("button", { name: /criar/i }).click();
  await page.waitForURL("**/configurar");
  await page.locator(`input[name=segment][value=${opts.segment}]`).locator("xpath=..").click();
  await page.getByRole("button", { name: "Começar a usar" }).click();
  await page.waitForURL("**/painel**");
}

export async function login(page: Page, email: string, password = PASSWORD) {
  await page.goto("/login");
  await page.fill("[name=email]", email);
  await page.fill("[name=password]", password);
  await page.getByRole("button", { name: "Entrar" }).click();
}

export async function logout(page: Page) {
  await page.context().clearCookies();
}

export async function openCashRegister(page: Page) {
  await page.goto("/caixa");
  await page.fill("[name=opening]", "100,00");
  await page.getByRole("button", { name: "Abrir caixa" }).click();
  await expect(page.getByText(/caixa aberto/i).first()).toBeVisible();
}

/** Responde "sim" na janela de confirmação do sistema. */
export async function acceptConfirm(page: Page) {
  await page.getByRole("alertdialog").locator("[data-confirm]").click();
}

/** Escolhe em um campo de busca (combobox): digita e toca na opção. */
export async function choose(field: Locator, text: string, option: string | RegExp = new RegExp(text, "i")) {
  await field.click();
  await field.fill(text);
  await field.page().getByRole("option", { name: option }).first().click();
}

/** Cadastra a pessoa. `access` com itens cria a função nova; sem itens, usa a função já cadastrada. */
export async function createMember(page: Page, person: { name: string; email: string; password?: string }, fn: string, access?: string[]) {
  await page.goto("/equipe/novo");
  await page.fill("[name=name]", person.name);
  await page.fill("[name=email]", person.email);
  if (access) {
    await page.check("[name=function][value=new]");
    await page.fill("[name=functionName]", fn);
    for (const key of access) await page.check(`[name=permissions][value=${key}]`);
  } else {
    await page.getByRole("radio", { name: new RegExp(`^${fn}`) }).check();
  }
  await page.fill("[name=password]", person.password ?? "provisoria1");
  await page.getByRole("button", { name: "Cadastrar" }).click();
  await page.waitForURL("**/equipe?criado=1");
}

/** Acessos de quem atende no balcão, usados nos testes que só precisam de alguém sem gestão. */
export const COUNTER_ACCESS = ["vender", "caixa", "faturamento", "clientes", "agenda", "consulta", "producao"];

/** Procura o produto ou serviço no PDV e toca no resultado. Repete a busca se a página ainda não respondia. */
export async function addItem(page: Page, name: string) {
  const found = page.locator("main button", { hasText: name }).first();
  await expect(async () => {
    await page.locator("[name=search]").fill(name);
    await expect(found).toBeVisible({ timeout: 1000 });
  }).toPass();
  await found.click();
}
