import { test, expect, type Page } from "@playwright/test";
import { Client } from "pg";
import { signup, uniqueEmail } from "./helpers";

async function order(page: Page) {
  await signup(page, { company: "Padaria Entregas", name: "Dono Teste", email: uniqueEmail("entrega"), segment: "padaria" });
  await page.goto("/compras/nova");
  await page.getByLabel("Produto", { exact: true }).selectOption({ label: "Coxinha (UN)" });
  await page.getByLabel("Quantidade", { exact: true }).fill("3");
  await page.getByLabel("Custo unitário").fill("3,33");
  await page.fill('[name="freight"]', "0,01");
  await page.getByRole("button", { name: "Criar pedido" }).click();
  await expect(page.getByLabel(/Receber Coxinha/)).toBeVisible();
  return page.url().split("?")[0].split("/").pop()!;
}

async function receive(page: Page, quantity: string) {
  await page.getByLabel(/Receber Coxinha/).fill(quantity);
  page.once("dialog", (dialog) => dialog.accept());
  await page.getByRole("button", { name: "Dar entrada no estoque" }).click();
}

async function balances(id: string) {
  const db = new Client({ connectionString: process.env.DATABASE_URL });
  await db.connect();
  try {
    const { rows } = await db.query(`select
      (select coalesce(sum(quantity),0)::int from stock_movements where purchase_id=$1) as qty,
      (select coalesce(sum(amount_cents),0)::int from finance_entries where purchase_id=$1) as cents`, [id]);
    return rows[0];
  } finally {
    await db.end();
  }
}

test("duas entregas fecham o pedido e uma aba antiga não duplica entrada", async ({ page, context }) => {
  const id = await order(page);
  const stale = await context.newPage();
  await stale.goto(page.url());
  await receive(page, "1");
  await expect(page.getByText("Recebida em parte")).toBeVisible();
  await expect(page.getByRole("link", { name: "Editar pedido" })).toHaveCount(0);
  expect(await balances(id)).toEqual({ qty: 1, cents: 333 });
  await receive(stale, "1");
  await expect(stale.getByText(/Outra entrega foi registrada/)).toBeVisible();
  await stale.close();
  await expect(page.getByLabel(/Receber Coxinha/)).toHaveValue("2");
  await receive(page, "2");
  await expect(page.getByText("Recebida", { exact: true })).toBeVisible();
  await expect(page.getByText(/Total das entregas/)).toContainText("10,00");
  expect(await balances(id)).toEqual({ qty: 3, cents: 1000 });
});

test("encerrar saldo não lança o restante e o estorno só devolve o recebido", async ({ page }) => {
  const id = await order(page);
  await receive(page, "1");
  await expect(page.getByText("Recebida em parte")).toBeVisible();
  page.once("dialog", (dialog) => dialog.accept());
  await page.getByRole("button", { name: "Encerrar saldo sem receber" }).click();
  await expect(page.getByText("Saldo encerrado", { exact: true })).toBeVisible();
  expect(await balances(id)).toEqual({ qty: 1, cents: 333 });
  await page.fill('[name="reason"]', "Devolução de teste");
  page.once("dialog", (dialog) => dialog.accept());
  await page.getByRole("button", { name: "Estornar compra" }).click();
  await expect(page.getByText("Cancelada", { exact: true })).toBeVisible();
  expect(await balances(id)).toEqual({ qty: 0, cents: 0 });
});

test("entrega paga impede estorno parcial e não permite receber além do saldo", async ({ page }) => {
  const id = await order(page);
  await page.selectOption('[name="payment"]', "avista");
  await receive(page, "1");
  await expect(page.getByText("Recebida em parte")).toBeVisible();
  await page.getByLabel(/Receber Coxinha/).fill("2,001");
  await expect(page.getByRole("button", { name: "Dar entrada no estoque" })).toBeDisabled();
  await page.fill('[name="reason"]', "Tentativa de devolução");
  page.once("dialog", (dialog) => dialog.accept());
  await page.getByRole("button", { name: "Estornar compra" }).click();
  await expect(page.getByText(/Esta compra tem parcela paga/)).toBeVisible();
  expect(await balances(id)).toEqual({ qty: 1, cents: 333 });
});
