import { readFileSync } from "node:fs";
import { expect, test } from "@playwright/test";
import { Client } from "pg";
import { cancelamentoGravado } from "../tests/support/evento";
import { readZip, sheetRows } from "../tests/support/zip";
import { createMember, login, logout, PASSWORD, signup, uniqueEmail } from "./helpers";

test("arquivo do contador: escolhe o mês, confere os valores e baixa a planilha e o ZIP", async ({ page }) => {
  const email = uniqueEmail("contador");
  const staff = uniqueEmail("so-relatorio");
  await signup(page, { company: "Loja Contábil", name: "Dona", email, segment: "outro" });
  const db = new Client({ connectionString: process.env.DATABASE_URL });
  await db.connect();
  try {
    const { rows } = await db.query("select company_id from users where email = $1", [email]);
    const company = rows[0].company_id;
    await db.query(
      `with c as (insert into cash_registers (company_id, opening_cents) values ($1, 0) returning id),
            p as (insert into products (company_id, name, price_cents, ncm) values ($1, 'Caderno', 5000, '48202000') returning id),
            s as (insert into sales (company_id, number, cash_register_id, subtotal_cents, discount_cents, total_cents, created_at)
                  select $1, n, c.id, 5000, 500, 4500, date_trunc('month', now()) - interval '10 days' from c, generate_series(1, 2) n returning id, number),
            i as (insert into sale_items (company_id, sale_id, kind, product_id, description, quantity, unit_price_cents, total_cents)
                  select $1, s.id, 'product', p.id, 'Caderno', 1, 5000, 5000 from s, p)
       insert into sale_payments (company_id, sale_id, method, amount_cents) select $1, id, 'pix', 4500 from s`,
      [company],
    );

    await page.goto("/relatorios");
    await page.getByRole("link", { name: "Arquivo para o contador" }).click();
    await expect(page.getByRole("heading", { name: "Arquivo para o contador" })).toBeVisible();
    // Abre no mês passado, que é o que se manda.
    await expect(page.getByText("R$ 90,00").first()).toBeVisible();
    await expect(page.getByText(/Vendas sem nota fiscal autorizada: R\$\s90,00/)).toBeVisible();

    const download = async (name: string) => {
      const [file] = await Promise.all([page.waitForEvent("download"), page.getByRole("link", { name }).click()]);
      return { name: file.suggestedFilename(), body: readFileSync(await file.path()) };
    };
    const sheet = await download("Baixar planilha (Excel)");
    expect(sheet.name).toMatch(/^contador-loja-contabil-\d{4}-\d{2}\.xlsx$/);
    expect(sheetRows(readZip(sheet.body), "Produtos")[1]).toEqual(["Caderno", "48202000", "", "", "UN", "2", "90"]);

    await db.query(
      `insert into fiscal_documents (company_id, sale_id, kind, environment, status, series, number, total_cents, access_key, protocol, xml, created_at)
       select company_id, id, 'nfce', 'producao', 'autorizado', '1', 1, total_cents, '352612' || repeat('7', 38), '135260000000001', '<NFe/>', created_at from sales where company_id = $1 and number = 1`,
      [company],
    );
    await page.reload();
    const zip = await download("Baixar planilha e XMLs (ZIP)");
    expect(zip.name).toMatch(/\.zip$/);
    // O XML guardado não traz o protocolo: todas as telas e o pacote avisam.
    const key = "352612" + "7".repeat(38);
    expect([...readZip(zip.body).keys()]).toContain(`xml/sem-protocolo/${key}.xml`);
    await expect(page.getByText(/1 NFC-e está com o XML sem o protocolo da SEFAZ/)).toBeVisible();
    const month = page.url();
    const { rows: notes } = await db.query("select id, sale_id, (created_at at time zone 'America/Sao_Paulo')::date::text as day from fiscal_documents where company_id = $1", [company]);
    await page.goto(`/notas?de=${notes[0].day}&ate=${notes[0].day}`);
    await expect(page.getByText("XML sem protocolo")).toBeVisible();
    await page.goto(`/vendas/${notes[0].sale_id}`);
    await expect(page.getByText(/A nota continua autorizada: não emita de novo/)).toBeVisible();
    const header = async () => (await page.request.get(`/notas/${notes[0].id}/xml`)).headers()["content-disposition"];
    expect(await header()).toContain(`${key}-sem-protocolo.xml`);

    await db.query("update fiscal_documents set xml = '<nfeProc><NFe/><protNFe/></nfeProc>' where id = $1", [notes[0].id]);
    expect(await header()).toContain(`"${key}.xml"`);
    await page.reload();
    await expect(page.getByRole("heading", { name: "Nota fiscal" })).toBeVisible();
    await expect(page.getByText(/A nota continua autorizada: não emita de novo/)).toHaveCount(0);
    // Cancelada: o comprovante do cancelamento é um arquivo à parte.
    const event = () => page.request.get(`/notas/${notes[0].id}/xml?evento=cancelamento`);
    expect((await event()).status()).toBe(404);
    await db.query("update fiscal_documents set status = 'cancelado' where id = $1", [notes[0].id]);
    await page.reload();
    await expect(page.getByText(/O XML do cancelamento não está guardado/)).toBeVisible();
    await db.query("update fiscal_documents set cancel_event = $2 where id = $1", [notes[0].id, JSON.stringify({ naoComprovado: { retido: true, evento: "EVENTO_INTERNO", retorno: "RETORNO_INTERNO" } })]);
    const pagina = await page.reload();
    expect(await pagina!.text()).not.toMatch(/EVENTO_INTERNO|RETORNO_INTERNO/);
    await expect(page.getByText(/O XML do cancelamento não pôde ser validado/)).toBeVisible();
    await expect(page.getByRole("link", { name: "Baixar XML do cancelamento" })).toHaveCount(0);
    const indisponivel = await event();
    expect(indisponivel.status()).toBe(404);
    expect(await indisponivel.text()).not.toMatch(/EVENTO_INTERNO|RETORNO_INTERNO/);
    const completo = cancelamentoGravado(key, "135260000000001");
    await db.query("update fiscal_documents set cancel_event = $2 where id = $1", [notes[0].id, JSON.stringify(completo)]);
    await page.reload();
    await expect(page.getByRole("link", { name: "Baixar XML do cancelamento" })).toBeVisible();
    await expect(page.getByText(/O XML do cancelamento não está guardado/)).toHaveCount(0);
    expect(await (await event()).body()).toEqual(Buffer.from(completo.xml));
    expect((await event()).headers()["content-disposition"]).toContain(`${key}-cancelamento.xml`);
    await db.query("update fiscal_documents set status = 'autorizado', cancel_event = null where id = $1", [notes[0].id]);

    await page.goto(month);
    await expect(page.getByText(/sem o protocolo da SEFAZ/)).toHaveCount(0);
    expect([...readZip((await download("Baixar planilha e XMLs (ZIP)")).body).keys()]).toContain(`xml/nfce/${key}.xml`);

    await page.getByLabel("Mês").selectOption({ index: 0 });
    await page.getByRole("button", { name: "Ver mês" }).click();
    await expect(page.getByText(/O mês ainda não terminou/)).toBeVisible();
    await expect(page.getByText("0 vendas")).toBeVisible();
    expect((await page.request.get("/relatorios/contador/baixar?mes=2999-01")).status()).toBe(400);
  } finally {
    await db.end();
  }

  // Quem vê relatórios mas não a lista de notas não recebe os XMLs da empresa.
  await createMember(page, { name: "Rita", email: staff, password: PASSWORD }, "Relatórios", ["relatorios"]);
  await logout(page);
  await login(page, staff);
  await page.waitForURL((u) => !u.pathname.startsWith("/login"));
  expect((await page.request.get("/relatorios/contador/baixar")).status()).toBe(403);
});
