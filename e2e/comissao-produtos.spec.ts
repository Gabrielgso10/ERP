import { Client } from "pg";
import { expect, test } from "@playwright/test";
import { openCashRegister, signup, uniqueEmail } from "./helpers";

test("comissão de produtos é opcional, descontada e exclui cancelamentos", async ({ page }) => {
  const email = uniqueEmail("comissao");
  await signup(page, { company: "Salão Comissão", name: "Dono Teste", email, segment: "salao" });
  await page.goto("/profissionais");
  await page.getByRole("link", { name: "Profissional exemplo" }).click();
  await page.waitForURL("**/profissionais/*");
  const rate = page.locator('[name="productCommission"]');
  const save = page.getByRole("button", { name: "Salvar" });
  await expect(rate).toHaveValue("");
  await rate.fill("100,01");
  await save.click();
  await expect(page.getByText(/Use um percentual/)).toBeVisible();
  await page.fill('[name="commission"]', "40");
  await rate.fill("7,5");
  await save.click();
  await page.waitForURL("**/profissionais");
  await openCashRegister(page);
  await page.goto("/pdv");
  await page.selectOption('[name="professionalId"]', { label: "Profissional exemplo" });
  await page.getByRole("button", { name: /^Escova/ }).click();
  await page.getByRole("button", { name: /^Esmalte/ }).click();
  await page.fill('[name="discount"]', "5,99");
  await page.getByRole("button", { name: "+ Pix" }).click();
  await page.getByRole("button", { name: "Finalizar venda" }).click();
  await page.getByRole("link", { name: "Ver venda" }).click();
  await page.waitForURL("**/vendas/*");
  const sale = page.url();

  await page.goto("/relatorios?por=profissional");
  const row = page.getByRole("row").filter({ hasText: "Profissional exemplo" });
  // R$ 45,00 × 40% + R$ 8,91 × 7,5%, com arredondamento ao centavo.
  await expect(row).toContainText(/45,00.*8,91.*53,91.*18,67/);
  const csv = await page.request.get("/relatorios/exportar?por=profissional");
  expect(await csv.text()).toContain(";18,67;");

  await page.goto(sale);
  await page.fill('[name="reason"]', "Cancelamento de teste");
  page.once("dialog", (dialog) => dialog.accept());
  await page.getByRole("button", { name: "Cancelar venda" }).click();
  await expect(page.getByText(/Cancelada em/)).toBeVisible();
  await page.goto("/relatorios?por=profissional");
  await expect(row).toHaveCount(0);

  // O arredondamento por linha perdia este desconto de um centavo.
  await page.goto("/pdv");
  await page.selectOption('[name="professionalId"]', { label: "Profissional exemplo" });
  for (const item of ["Manicure", "Pedicure", "Esmalte"]) {
    await page.getByRole("button", { name: new RegExp("^" + item) }).click();
  }
  await page.fill('[name="discount"]', "0,01");
  await page.getByRole("button", { name: "+ Pix" }).click();
  await page.getByRole("button", { name: "Finalizar venda" }).click();
  await expect(page.getByText(/Venda nº .* registrada/)).toBeVisible();
  await page.goto("/relatorios?por=profissional");
  await expect(row).toContainText(/74,99.*9,90.*84,89.*30,74/);

  // Taxas alteradas só valem para novos fechamentos.
  await page.goto("/profissionais");
  await page.getByRole("link", { name: "Profissional exemplo" }).click();
  await page.fill('[name="commission"]', "20");
  await rate.fill("0");
  await save.click();
  await page.waitForURL("**/profissionais");

  // Venda direta, sem agendamento. A desativação precisa manter o vínculo com a venda.
  await page.goto("/profissionais");
  await page.getByRole("link", { name: "Profissional exemplo" }).click();
  page.once("dialog", (dialog) => dialog.accept());
  await page.getByRole("button", { name: "Excluir (ou desativar)" }).click();
  await page.waitForURL("**/profissionais");
  await expect(page.getByRole("row").filter({ hasText: "Profissional exemplo" })).toContainText(/Inativ/i);
  await page.goto("/relatorios?por=profissional");
  await expect(row).toContainText(/74,99.*9,90.*84,89.*30,74/);

  // Simula uma venda anterior à migração, sem taxa nem valor registrados.
  const db = new Client({ connectionString: process.env.DATABASE_URL });
  await db.connect();
  try {
    await db.query(`with antiga as (
      insert into sales (company_id, number, cash_register_id, professional_id, subtotal_cents, total_cents)
      select s.company_id, 999, s.cash_register_id, s.professional_id, 1000, 1000
      from sales s join users u on u.company_id=s.company_id where u.email=$1 and s.status='completed'
      returning id, company_id
    ) insert into sale_items (company_id, sale_id, kind, description, quantity, unit_price_cents, total_cents)
      select company_id, id, 'service', 'Serviço antigo', 1, 1000, 1000 from antiga`, [email]);
  } finally {
    await db.end();
  }
  await page.reload();
  await expect(row).toHaveCount(2);
  await expect(page.getByText(/Comissão comprovada:.*30,74/)).toBeVisible();
  await expect(row.filter({ hasText: "estimado pela taxa atual" })).toContainText(/2,00/);
  const mixed = await (await page.request.get("/relatorios/exportar?por=profissional")).text();
  expect(mixed).toContain(";30,74;0,00;Registrado na venda;");
  expect(mixed).toContain(";0,00;2,00;Legado · estimado pela taxa atual;");
});
