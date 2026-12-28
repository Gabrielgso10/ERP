import { expect, test, type Page } from "@playwright/test";
import { acceptConfirm, createMember, login, logout, openCashRegister, PASSWORD, signup, uniqueEmail } from "./helpers";

const owner = uniqueEmail("adm");
const cashier = uniqueEmail("caixa");
const stocker = uniqueEmail("estoque");
let ingredientUrl = "";
const menu = (page: Page) => page.getByRole("navigation", { name: "Menu principal" }).first();

test.describe.configure({ mode: "serial" });

async function firstAccess(page: Page, email: string) {
  await logout(page);
  await login(page, email, "provisoria1");
  await page.waitForURL("**/trocar-senha");
  await page.fill("[name=current]", "provisoria1");
  await page.fill("[name=password]", PASSWORD);
  await page.fill("[name=confirm]", PASSWORD);
  await page.getByRole("button", { name: "Criar senha e entrar" }).click();
  await page.waitForURL("**/painel");
}

async function blocked(page: Page, paths: string[]) {
  for (const path of paths) {
    await page.goto(path);
    await expect(page, path).toHaveURL(/\/painel$/);
  }
}

test("administrador cria caixa e estoquista e faz uma venda", async ({ page }) => {
  await signup(page, { company: "Padaria Acessos", name: "Dona Ana", email: owner, segment: "padaria" });
  await page.goto("/equipe/novo");
  // O sistema não traz função pronta. Sem marcar nenhum acesso não cadastra: ninguém entra com acesso por engano.
  await expect(page.locator("[name=function]")).toHaveCount(2);
  await page.fill("[name=functionName]", "Sem nada");
  await page.fill("[name=name]", "Sem tipo");
  await page.fill("[name=email]", uniqueEmail("sem"));
  await page.fill("[name=password]", "provisoria1");
  await page.getByRole("button", { name: "Cadastrar" }).click();
  await expect(page.getByText("Marque pelo menos um acesso.")).toBeVisible();

  await createMember(page, { name: "Carla Caixa", email: cashier }, "Caixa", ["vender", "caixa", "consulta"]);
  // Função cadastrada antes, na tela de funções: ao escolher, os acessos vêm marcados.
  await page.getByRole("link", { name: "Funções", exact: true }).click();
  await page.getByRole("link", { name: "Nova função" }).click();
  await page.fill("[name=name]", "Estoquista");
  await page.check("[name=permissions][value=produtos]");
  await page.check("[name=permissions][value=estoque]");
  await page.getByRole("button", { name: "Cadastrar função" }).click();
  await expect(page.getByRole("row", { name: /Estoquista/ })).toContainText("Consultar");
  await page.goto("/equipe/novo");
  await page.getByRole("radio", { name: /^Estoquista/ }).check();
  await expect(page.locator("[name=permissions]:checked")).toHaveCount(3);
  await page.getByRole("radio", { name: /^Caixa/ }).check();
  await expect(page.locator("[name=permissions][value=estoque]")).not.toBeChecked();
  await createMember(page, { name: "Edu Estoque", email: stocker }, "Estoquista");
  await expect(page.getByRole("row", { name: /Carla Caixa/ })).toContainText("Caixa");
  await expect(page.getByRole("row", { name: /Edu Estoque/ })).toContainText("Estoquista");

  await openCashRegister(page);
  await page.goto("/pdv");
  await page.getByRole("button", { name: /^Coxinha/ }).click();
  await page.getByRole("button", { name: "+ Pix" }).click();
  await page.getByRole("button", { name: "Finalizar venda" }).click();
  await expect(page.getByText(/Venda nº 1 registrada/)).toBeVisible();
});

test("estoquista cadastra produto e ajusta estoque, sem vendas, custos nem faturamento", async ({ page }) => {
  await firstAccess(page, stocker);
  await expect(menu(page).getByRole("link")).toHaveText(["Painel", "Produtos e estoque", "Estoque"]);
  await expect(page.getByText(/Faturamento/)).toHaveCount(0);
  await blocked(page, ["/pdv", "/vendas", "/caixa", "/clientes", "/financeiro", "/relatorios", "/notas", "/compras", "/equipe", "/configuracoes"]);
  expect((await page.request.get("/busca/clientes?q=a")).status()).toBe(403);

  await page.goto("/produtos/novo");
  await expect(page.locator("[name=cost]")).toHaveCount(0);
  await page.fill("[name=name]", "Suco de uva");
  await page.fill("[name=barcode]", "7891234567895");
  await page.fill("[name=price]", "8,50");
  await page.fill("[name=stockQty]", "10");
  await page.getByRole("button", { name: "Salvar" }).click();
  await page.waitForURL("**/produtos");
  await page.getByRole("link", { name: "Suco de uva" }).click();
  await expect(page.getByRole("button", { name: /Excluir/ })).toHaveCount(0);
  await page.selectOption("[name=reason]", "perda");
  await page.locator("[name=quantity]").fill("2");
  await page.locator("[name=notes]").fill("Garrafa quebrada");
  await page.getByRole("button", { name: "Ajustar estoque" }).click();
  await expect(page.getByText("Estoque ajustado.")).toBeVisible();
  await page.goto("/produtos");
  await page.getByRole("link", { name: "Farinha de trigo" }).click();
  await expect(page.getByRole("heading", { name: "Farinha de trigo" })).toBeVisible();
  ingredientUrl = new URL(page.url()).pathname;
  await page.goto("/estoque");
  await expect(page.getByRole("row", { name: /Suco de uva/ })).toContainText("8 UN");
  await expect(page.getByText(/custo/i)).toHaveCount(0);
});

test("caixa bipa, vende e fecha sem ver o faturamento", async ({ page }) => {
  await firstAccess(page, cashier);
  await expect(menu(page).getByRole("link")).toHaveText(["Painel", "Vender (balcão)", "Minhas vendas", "Abrir/fechar caixa", "Produtos e estoque"]);
  await expect(page.getByText(/Faturamento/)).toHaveCount(0);
  await blocked(page, ["/estoque", "/produtos/novo", "/clientes", "/financeiro", "/relatorios", "/notas", "/compras", "/equipe", "/configuracoes"]);
  // Nos campos de busca, o caixa vê só produtos à venda e nunca o telefone dos clientes.
  expect(await (await page.request.get("/busca/produtos?q=farinha")).json()).toEqual([]);
  for (const c of await (await page.request.get("/busca/clientes?q=")).json()) expect(Object.keys(c)).toEqual(["id", "name"]);
  expect((await page.request.get("/relatorios/exportar")).status()).toBe(403);

  // Consulta de preços: só o que está à venda, nem pelo endereço direto do insumo.
  await page.goto("/produtos");
  await expect(page.getByRole("row", { name: /Coxinha/ })).toBeVisible();
  await expect(page.getByText(/Farinha de trigo|insumo/)).toHaveCount(0);
  await page.goto(ingredientUrl);
  await expect(page.getByRole("heading", { name: "Farinha de trigo" })).toHaveCount(0);

  await page.goto("/pdv");
  const search = page.locator("input[name=search]");
  await search.fill("7891234567895");
  await search.press("Enter");
  await expect(page.getByLabel("Quantidade de Suco de uva")).toHaveValue("1");
  await page.getByRole("button", { name: "+ Dinheiro" }).click();
  await page.getByRole("button", { name: "Finalizar venda" }).click();
  await expect(page.getByText(/Venda nº 2 registrada/)).toBeVisible();

  // Só a própria venda, sem totais; a da administradora não aparece.
  await page.goto("/vendas");
  await expect(page.locator("tbody tr")).toHaveCount(1);
  await expect(page.getByText("Ticket médio")).toHaveCount(0);
  await page.locator("tbody a").click();
  await expect(page.getByRole("heading", { name: "Venda nº 2" })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Cancelar venda" })).toHaveCount(0);

  await page.goto("/caixa");
  await expect(page.getByText(/Total vendido|Esperado/)).toHaveCount(0);
  await expect(page.getByText("Fechamentos anteriores")).toHaveCount(0);
  await page.fill("[name=amount]", "5000,00");
  await page.getByRole("button", { name: "Registrar" }).click();
  await expect(page.getByText(/maior que o dinheiro que deveria estar na gaveta/).first()).toBeVisible();
  await expect(page.getByText("108,50")).toHaveCount(0);
  await page.fill("[name=counted]", "108,50");
  await page.getByRole("button", { name: "Fechar caixa" }).click();
  await acceptConfirm(page);
  await expect(page.getByText(/Caixa fechado\. A conferência/)).toBeVisible();
});

test("mudar os acessos vale na hora, inclusive para uma tela já aberta", async ({ browser }) => {
  const stockPage = await (await browser.newContext()).newPage();
  await login(stockPage, stocker);
  await stockPage.waitForURL("**/painel");
  await stockPage.goto("/produtos");
  await stockPage.getByRole("link", { name: "Suco de uva" }).click();
  await stockPage.fill("[name=price]", "1,00");

  const admPage = await (await browser.newContext()).newPage();
  await login(admPage, owner);
  await admPage.waitForURL("**/painel");
  await admPage.goto("/equipe");
  await admPage.getByRole("link", { name: "Edu Estoque" }).click();
  await admPage.uncheck("[name=permissions][value=produtos]");
  await expect(admPage.getByText("Acessos diferentes da função Estoquista.")).toBeVisible();
  await admPage.check("[name=permissions][value=relatorios]");
  await expect(admPage.locator("[name=permissions][value=faturamento]")).toBeChecked();
  await admPage.uncheck("[name=permissions][value=faturamento]");
  await expect(admPage.locator("[name=permissions][value=relatorios]")).not.toBeChecked();
  await admPage.getByRole("button", { name: "Salvar" }).click();
  await expect(admPage.getByText("Alterações salvas.")).toBeVisible();
  await admPage.reload();
  await expect(admPage.locator("[name=permissions][value=produtos]")).not.toBeChecked();

  // O servidor recusa o formulário que já estava aberto e o preço não muda.
  await stockPage.getByRole("button", { name: "Salvar" }).click();
  await expect(stockPage.getByText("Seu acesso não permite cadastrar ou alterar produtos.")).toBeVisible();
  await stockPage.goto("/produtos");
  await expect(stockPage.getByRole("row", { name: /Suco de uva/ })).toContainText("8,50");
});

test("editar e excluir a função avisa o que acontece com as pessoas", async ({ page }) => {
  await login(page, owner);
  await page.waitForURL("**/painel");
  await page.goto("/equipe");
  // Edu ficou diferente da função no teste anterior; Carla segue a função.
  await expect(page.getByRole("row", { name: /Edu Estoque/ })).toContainText("Estoquista (acessos diferentes)");
  await page.goto("/equipe/funcoes");
  await page.getByRole("link", { name: "Estoquista", exact: true }).click();
  await expect(page.getByText(/Passaria a ter: Cadastrar e alterar produtos/)).toBeVisible();
  await page.getByLabel(/Deixar Edu Estoque igual à função/).check();
  await page.getByRole("button", { name: "Salvar" }).click();
  await expect(page.getByText("Função salva. 1 pessoa atualizada.")).toBeVisible();
  await expect(page.getByText("Pessoas com acessos diferentes desta função")).toHaveCount(0);
  await page.goto("/equipe/funcoes");
  await page.getByRole("link", { name: "Caixa", exact: true }).click();
  await expect(page.getByLabel(/a pessoa que já está nesta função/)).toBeChecked();
  await page.check("[name=permissions][value=clientes]");
  await page.getByRole("button", { name: "Salvar" }).click();
  await expect(page.getByText("Função salva. 1 pessoa atualizada.")).toBeVisible();

  await page.getByRole("button", { name: "Excluir função" }).click();
  await expect(page.getByText(/A pessoa desta função continua com os mesmos acessos, mas sem função/)).toBeVisible();
  await acceptConfirm(page);
  await page.waitForURL("**/equipe/funcoes");
  await expect(page.getByRole("link", { name: "Caixa", exact: true })).toHaveCount(0);
  await page.goto("/equipe");
  await expect(page.getByRole("row", { name: /Carla Caixa/ })).toContainText("Sem função");
  await page.getByRole("link", { name: "Carla Caixa" }).click();
  await expect(page.locator("[name=permissions]:checked")).toHaveCount(4);

  // Função criada na edição passa a ser uma das opções.
  await page.check("[name=function][value=new]");
  await page.fill("[name=functionName]", "Atendimento");
  await page.getByRole("button", { name: "Salvar" }).click();
  await expect(page.getByText("Alterações salvas.")).toBeVisible();
  await expect(page.getByRole("radio", { name: /^Atendimento/ })).toBeChecked();
});
