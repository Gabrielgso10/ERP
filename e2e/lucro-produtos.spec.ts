import { expect, test } from "@playwright/test";
import { Client } from "pg";
import { openCashRegister, signup, uniqueEmail } from "./helpers";

test("lucro por unidade no celular distingue vazio, zero, prejuízo e insumo", async ({ page }) => {
  await signup(page, { company: "Loja Teste", name: "Dona", email: uniqueEmail("lucro"), segment: "padaria" });
  await page.setViewportSize({ width: 360, height: 800 });
  await page.goto("/produtos/novo");
  await page.fill("[name=name]", "Aveia especial");
  await page.getByRole("radio", { name: "KG Quilo" }).check();
  const cost = page.getByLabel(/Valor de compra por quilo/);
  const price = page.getByLabel(/Valor de venda por quilo/);
  const result = page.getByTestId("lucro");
  await expect(result).toHaveAttribute("role", "status");
  await expect(result).toHaveAttribute("aria-atomic", "true");
  await expect(cost).toHaveAccessibleDescription(/Custo médio/);
  await cost.fill("7,51");
  await cost.press("Tab");
  await expect(price).toBeFocused();
  await expect(result).toContainText("Informe os dois valores");
  await price.fill("0");
  await expect(result).toContainText("Prejuízo por KG -R$ 7,51");
  await expect(result).toContainText("indefinida");
  await price.fill("10,00");
  await expect(result).toContainText("Lucro bruto por KG R$ 2,49");
  await expect(result).toContainText("Margem 24,9%");
  await cost.fill("");
  await expect(result).toContainText("Informe os dois valores");
  await cost.fill("0");
  await expect(result).toContainText("Margem 100%");
  await cost.fill("10,01");
  await expect(result).toContainText("Prejuízo por KG -R$ 0,01");
  await page.uncheck("[name=sellable]");
  await expect(result).toHaveCount(0);
  await page.check("[name=sellable]");
  await page.getByRole("button", { name: "Salvar" }).click();
  await page.waitForURL("**/produtos");
  const row = page.locator("tr").filter({ hasText: "Aveia especial" });
  await expect(row).toContainText("Prejuízo -R$ 0,01 / KG");
  await expect(row).toContainText("-0,1%");
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
});

test("custos restritos no HTML, RSC, ação e CSV para equipe antiga e personalizada", async ({ page }) => {
  const email = uniqueEmail("restrito");
  await signup(page, { company: "Loja Teste", name: "Dona", email, segment: "padaria" });
  const db = new Client({ connectionString: process.env.DATABASE_URL });
  await db.connect();
  try {
    const { id } = (await db.query(
      "insert into products(company_id,name,price_cents,cost_cents,recipe_yield) select company_id,'Amostra',900000,712345,2 from users where email=$1 returning id",
      [email],
    )).rows[0];
    await db.query(
      `with ingredient as (
         insert into products(company_id,name,cost_cents,sellable)
         select company_id,'Insumo',2468,false from products where id=$1 returning company_id,id
       )
       insert into recipe_items(company_id,product_id,ingredient_id,quantity) select company_id,$1,id,1 from ingredient`,
      [id],
    );
    const path = `/produtos/${id}`;
    const restricted = /\b(712345|187655)\b|7\.?123,45|1\.?876,55|20,9%|Lucro bruto|Custo e margem|Ficha técnica atual|12,34/;
    await page.goto(path);
    await expect(page.getByTestId("lucro")).toContainText("R$ 1.876,55");
    await expect(page.getByText(/Ficha técnica atual/)).toContainText("R$ 12,34 por UN");
    for (const permissions of [null, ["produtos", "relatorios"]]) {
      await db.query("update users set role='staff', permissions=$1 where email=$2", [permissions, email]);
      for (const url of ["/produtos", path]) {
        const html = await page.goto(url);
        expect(html?.ok()).toBe(true);
        expect(await html!.text()).not.toMatch(restricted);
        const rsc = await page.request.get(url, { headers: { RSC: "1" } });
        expect(rsc.headers()["content-type"]).toContain("text/x-component");
        expect(await rsc.text()).not.toMatch(restricted);
        await expect(page.locator("[name=cost]")).toHaveCount(0);
        await expect(page.getByText("Amostra", { exact: true }).first()).toBeVisible();
      }
      const csv = await page.request.get("/relatorios/exportar?por=produto");
      expect(csv.status()).toBe(permissions ? 200 : 403);
      expect(await csv.text()).not.toMatch(/custo|lucro|margem/i);
    }
    await page.fill("[name=price]", "90,00");
    await page.locator("[name=price]").evaluate((el) => {
      const input = document.createElement("input");
      input.name = "cost";
      input.value = "123,12";
      el.closest("form")!.append(input);
    });
    const saved = page.waitForResponse((r) => r.request().method() === "POST" && r.url().endsWith(path));
    await page.getByRole("button", { name: "Salvar" }).click();
    await page.waitForURL("**/produtos");
    expect(await (await saved).text()).not.toMatch(restricted);
    expect((await db.query("select cost_cents,price_cents from products where id=$1", [id])).rows[0])
      .toEqual({ cost_cents: 712345, price_cents: 9000 });
  } finally {
    await db.end();
  }
});

for (const sellable of [false, true]) {
  test(`NCM recusado mantém a escolha de ${sellable ? "vender um insumo" : "cadastrar um insumo"} no banco e no PDV`, async ({ page }) => {
    const email = uniqueEmail("insumo");
    const name = "Amostra especial";
    await signup(page, { company: "Loja Teste", name: "Dona", email, segment: "comercio" });
    const db = new Client({ connectionString: process.env.DATABASE_URL });
    await db.connect();
    try {
      const { company_id } = (await db.query("select company_id from users where email = $1", [email])).rows[0];
      if (sellable) {
        const { id } = (await db.query(
          "insert into products(company_id,name,sellable) values ($1,$2,false) returning id", [company_id, name],
        )).rows[0];
        await page.goto(`/produtos/${id}`);
      } else {
        await page.goto("/produtos/novo");
        await page.fill("[name=name]", name);
      }
      const checkbox = page.getByRole("checkbox", { name: /Vende no PDV/ });
      await checkbox.setChecked(sellable);
      await page.fill("[name=cost]", "7,51");
      await page.fill("[name=price]", "10,00");
      await page.fill("[name=ncm]", "123");
      const save = page.getByRole("button", { name: "Salvar", exact: true });
      await save.click();
      await expect(page.locator("#ncm ~ p.text-red-600")).toBeVisible();
      expect.soft(await checkbox.isChecked()).toBe(sellable);
      await expect(page.getByTestId("lucro")).toHaveCount(sellable ? 1 : 0);
      if (sellable) await expect(page.getByTestId("lucro")).toContainText("R$ 2,49");
      await page.fill("[name=ncm]", "19052090");
      await save.click();
      await page.waitForURL("**/produtos");
      const saved = await db.query(
        "select sellable, price_cents, cost_cents, ncm from products where company_id=$1 and name=$2", [company_id, name],
      );
      expect.soft(saved.rows).toEqual([{ sellable, price_cents: 1000, cost_cents: 751, ncm: "19052090" }]);
    } finally {
      await db.end();
    }
    await openCashRegister(page);
    await page.goto("/pdv");
    const search = page.locator("[name=search]");
    await search.fill(name);
    if (sellable) {
      await expect(page.getByRole("button", { name: /^Amostra especial/ })).toBeVisible();
      await search.press("Enter");
      await expect(page.getByLabel(`Quantidade de ${name}`)).toHaveValue("1");
    } else {
      await expect(page.getByText("Nenhum item encontrado.")).toBeVisible();
      await expect(page.getByRole("button", { name: /^Amostra especial/ })).toHaveCount(0);
    }
  });
}
