import { expect, test } from "@playwright/test";
import { Client } from "pg";
import { signup, uniqueEmail } from "./helpers";

test("parado no celular, prazo por empresa e custo restrito no servidor", async ({ page }) => {
  const email = uniqueEmail("parado");
  await signup(page, { company: "Estoque A", name: "Ana", email, segment: "outro" });
  const db = new Client({ connectionString: process.env.DATABASE_URL });
  await db.connect();
  const url = "/estoque?situacao=parado";
  try {
    const { rows: [owner] } = await db.query("select company_id from users where email=$1", [email]);
    const company = owner.company_id;
    await db.query(
      `with p as (
        insert into products(company_id,name,stock_qty,cost_cents) values ($1,'Jasmim',1,712345) returning id,company_id
       ) insert into stock_movements(company_id,product_id,quantity,reason,created_at)
         select company_id,id,1,'estoque_inicial',now()-interval '100 days' from p`, [company]);
    await page.setViewportSize({ width: 360, height: 720 });
    await page.goto("/painel");
    const indicador = page.getByRole("link", { name: /Estoque parado/ });
    await expect(indicador).toContainText(/Saldo atual a custo de .*7\.123,45/);
    await indicador.click();
    await expect(page.getByText("Saldo atual pelo custo médio")).toBeVisible();
    await expect(page.getByText(/Mesmo após zerar o estoque/)).toBeVisible();
    await expect(page.getByText("Jasmim", { exact: true }).first()).toBeVisible();
    await expect(page.getByText("100 dias desde a primeira entrada")).toBeVisible();
    await expect(page.getByText(/7\.123,45/).first()).toBeVisible();
    await page.getByText("Alterar prazo da empresa").click();
    const field = page.getByRole("spinbutton", { name: "Dias sem saída" });
    await expect(field).toHaveValue("90");
    await field.fill("101");
    await page.getByRole("button", { name: "Salvar prazo" }).click();
    await expect(page.getByText("Nenhum produto com esse filtro.")).toBeVisible();
    await expect(page.getByText("Prazo da empresa atualizado.")).toBeVisible();
    expect(await page.evaluate(() => document.body.scrollWidth <= window.innerWidth)).toBe(true);
    await page.goto("/painel");
    await expect(page.getByRole("link", { name: /Estoque parado/ })).toHaveCount(0);
    await page.goto(url);
    await page.getByText("Alterar prazo da empresa").click();
    await expect(field).toHaveValue("101");
    await field.fill("100");
    await page.getByRole("button", { name: "Salvar prazo" }).click();
    await expect(page.getByText("Jasmim", { exact: true }).first()).toBeVisible();
    await db.query("update users set role='staff', permissions=$1 where email=$2", [["estoque","consulta"],email]);
    // O formulário ainda estava aberto quando a permissão mudou.
    await field.fill("5");
    // A troca de perfil pode provocar nova navegação. Leia o POST real antes de
    // entregá-lo ao navegador, que pode descartar o corpo da resposta anterior.
    let body = "";
    await page.route("**/estoque?*", async route => {
      if (route.request().method() !== "POST") return route.continue();
      const response = await route.fetch({ maxRedirects: 0 });
      body = await response.text();
      await route.fulfill({ response });
    });
    await page.getByRole("button", { name: "Salvar prazo" }).click();
    await expect.poll(() => body).toContain("Seu acesso não permite alterar o prazo");
    expect(body).not.toMatch(/712345|7\.?123,45/);
    expect((await db.query("select idle_stock_days from companies where id=$1", [company])).rows[0].idle_stock_days).toBe(100);
    for (const path of [url, "/painel"]) {
      const restricted = /712345|7\.?123,45|Saldo atual pelo custo|Saldo atual a custo/;
      const html = await page.goto(path);
      expect(html?.ok()).toBe(true);
      expect(await html!.text()).not.toMatch(restricted);
      const rsc = await page.request.get(path, { headers: { RSC: "1" } });
      expect(rsc.headers()["content-type"]).toContain("text/x-component");
      expect(await rsc.text()).not.toMatch(restricted);
      await expect(page.getByText("Alterar prazo da empresa")).toHaveCount(0);
      if (path === url) await expect(page.getByText("100 dias desde a primeira entrada")).toBeVisible();
      else await expect(page.getByRole("link", { name: /Estoque parado/ })).toBeVisible();
    }
    await db.query("update companies set modules=ARRAY['servicos'] where id=$1", [company]);
    await page.goto(url);
    await expect(page).toHaveURL(/\/painel/);
    await expect(page.getByRole("link", { name: /Estoque parado/ })).toHaveCount(0);
  } finally {
    await db.end();
  }
});

test("prazo alterado na segunda página mantém filtro e volta aos resultados disponíveis pelo teclado", async ({ page }) => {
  const email = uniqueEmail("parado-pagina");
  await signup(page, { company: "Estoque B", name: "Bia", email, segment: "outro" });
  const db = new Client({ connectionString: process.env.DATABASE_URL });
  await db.connect();
  try {
    await db.query(
      `with p as (
         insert into products(company_id,name,stock_qty,cost_cents)
         select company_id, case when i=1 then 'Essência antiga' else 'Essência comum' end, 1, 300
         from users cross join generate_series(1,51) i where email=$1 returning id,company_id,name
       ) insert into stock_movements(company_id,product_id,quantity,reason,created_at)
         select company_id,id,1,'estoque_inicial',now() - case when name='Essência antiga'
           then interval '150 days' else interval '95 days' end from p`, [email]);
    await page.setViewportSize({ width: 320, height: 568 });
    await page.goto("/estoque");
    const search = page.getByRole("textbox", { name: "Buscar" });
    await search.focus();
    await page.keyboard.type("Ess");
    await page.keyboard.press("Tab"); // categoria
    await page.keyboard.press("Tab"); // tipo
    await page.keyboard.press("Tab"); // situação
    await expect(page.getByRole("combobox", { name: "Situação" })).toBeFocused();
    await page.keyboard.press("ArrowDown");
    await page.keyboard.press("Tab");
    await page.keyboard.press("Enter");
    await expect(page.getByRole("navigation", { name: "Páginas" })).toContainText("1 a 50 de 51");
    const next = page.getByRole("link", { name: "Próxima" });
    await next.focus();
    await page.keyboard.press("Enter");
    await expect(page.getByRole("navigation", { name: "Páginas" })).toContainText("51 a 51 de 51");
    await expect(page.getByText("95 dias desde a primeira entrada")).toBeVisible();
    const summary = page.locator("summary").filter({ hasText: "Alterar prazo da empresa" });
    await summary.focus();
    await page.keyboard.press("Enter");
    await page.keyboard.press("Tab");
    await expect(page.getByRole("spinbutton", { name: "Dias sem saída" })).toBeFocused();
    await page.keyboard.press("Control+a");
    await page.keyboard.type("120");
    await page.keyboard.press("Enter");
    await expect(page.getByText("Essência antiga", { exact: true }).first()).toBeVisible();
    await expect(search).toHaveValue("Ess");
    await expect(page.getByText("150 dias desde a primeira entrada")).toBeVisible();
    await expect(page.getByRole("navigation", { name: "Páginas" })).toHaveCount(0);
    expect(await page.evaluate(() => document.body.scrollWidth <= window.innerWidth)).toBe(true);
  } finally {
    await db.end();
  }
});

test("histórico insuficiente mantém a situação ao filtrar e reflete a primeira entrada por inventário", async ({ page }) => {
  const email = uniqueEmail("contagem-parado");
  await signup(page, { company: "Loja de ensaio", name: "Ana", email, segment: "outro" });
  const db = new Client({ connectionString: process.env.DATABASE_URL });
  await db.connect();
  try {
    const { rows: [owner] } = await db.query("select company_id from users where email=$1", [email]);
    const company = owner.company_id;
    await db.query(
      `insert into products(company_id,name,category,stock_qty,sellable) values
       ($1,'Base floral','Aromas',3,false), ($1,'Base sem saldo','Aromas',0,false), ($1,'Base vendável','Aromas',2,true)`,
      [company],
    );
    await page.setViewportSize({ width: 360, height: 640 });
    await page.goto("/estoque?situacao=parado");
    await page.getByRole("link", { name: "Histórico insuficiente" }).click();
    const floral = page.getByText("Base floral", { exact: true });
    const venda = page.getByText("Base vendável", { exact: true });
    await expect(floral).toBeVisible();
    await expect(venda).toBeVisible();
    await expect(page.getByText("Base sem saldo", { exact: true })).toHaveCount(0);
    await expect(page.getByRole("combobox", { name: "Situação" })).toHaveValue("desconhecido");
    await page.getByRole("combobox", { name: "Tipo" }).selectOption("insumo");
    await page.getByRole("combobox", { name: "Categoria" }).selectOption("Aromas");
    await page.getByRole("button", { name: "Filtrar" }).click();
    await expect(venda).toHaveCount(0);
    await expect(floral).toBeVisible();

    await page.getByRole("link", { name: "Inventário (contagem)" }).click();
    await page.getByLabel(/Contado de Base floral em/).fill("4");
    await page.getByRole("button", { name: /Salvar contagem/ }).click();
    await page.getByRole("button", { name: "Ajustar estoque" }).click();
    await expect(page.getByText(/Inventário salvo/)).toBeVisible();
    const { rows: [item] } = await db.query("select stock_qty from products where company_id=$1 and name='Base floral'", [company]);
    expect(Number(item.stock_qty)).toBe(4);
    for (const situacao of ["desconhecido", "parado", "todos"]) {
      await page.goto(`/estoque?tipo=insumo&categoria=Aromas&situacao=${situacao}`);
      await expect(floral).toHaveCount(situacao === "todos" ? 1 : 0);
    }
  } finally {
    await db.end();
  }
});
