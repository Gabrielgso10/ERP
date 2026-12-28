import { expect, test, type Page } from "@playwright/test";
import { Client } from "pg";
import { acceptConfirm, signup, uniqueEmail } from "./helpers";
import { addDays } from "../src/lib/agenda";
import { todayISO } from "../src/lib/format";
import { upcomingHolidays } from "../src/lib/schedule-blocks";

/** Barbearia com dois profissionais que atendem todos os dias, para o teste não depender do dia da semana. */
async function barbershop(page: Page) {
  const email = uniqueEmail("folgas");
  await signup(page, { company: "Barbearia Folgas", name: "Dono", email, segment: "barbearia" });
  const db = new Client({ connectionString: process.env.DATABASE_URL });
  await db.connect();
  try {
    const { rows } = await db.query("select company_id from users where email = $1", [email]);
    const company = rows[0].company_id;
    await db.query("delete from professionals where company_id = $1", [company]);
    await db.query("insert into professionals (company_id, name) values ($1, 'Caio'), ($1, 'Davi')", [company]);
    await db.query(
      "insert into professional_hours (company_id, professional_id, weekday, start_min, end_min) select $1, p.id, d, 540, 1140 from professionals p, generate_series(0, 6) d where p.company_id = $1",
      [company],
    );
    await db.query("insert into services (company_id, name, price_cents, duration_min) values ($1, 'Corte de teste', 4000, 30)", [company]);
  } finally {
    await db.end();
  }
}

async function fillAppointment(page: Page, who: string, date: string, time: string, customer: string) {
  await page.goto(`/agenda/novo?data=${date}`);
  await page.locator("select[name=professionalId]").selectOption({ label: who });
  await page.fill("[name=time]", time);
  await page.fill("[name=customerName]", customer);
  await page.getByText("Corte de teste").click();
}

test("férias avisam dos clientes marcados, bloqueiam a agenda e só aceitam encaixe marcado", async ({ page }) => {
  await barbershop(page);
  const day = addDays(todayISO(), 9);
  await fillAppointment(page, "Caio", day, "10:00", "Marcos");
  await page.getByRole("button", { name: "Agendar" }).click();
  await page.waitForURL(`**/agenda?data=${day}`);

  // Cadastra as férias: mostra quem já está marcado e só grava na segunda vez.
  await page.getByRole("link", { name: "Folgas e feriados" }).click();
  await page.getByRole("link", { name: "Nova folga" }).click();
  await page.waitForURL("**/agenda/folgas/nova");
  await page.locator("select[name=professionalId]").selectOption({ label: "Caio" });
  await page.locator("select[name=kind]").selectOption("ferias");
  await page.fill("[name=startDate]", day);
  await page.fill("[name=endDate]", addDays(day, 5));
  await page.getByRole("button", { name: "Salvar" }).click();
  await expect(page.getByText("Há 1 cliente marcado neste período.")).toBeVisible();
  await expect(page.getByRole("link", { name: /Marcos com Caio/ })).toBeVisible();
  await expect(page.locator("select[name=kind]")).toHaveValue("ferias");
  await page.getByRole("button", { name: "Salvar mesmo assim" }).click();
  await page.waitForURL("**/agenda/folgas");
  await expect(page.locator("tbody tr")).toContainText(["Férias"]);

  // Na agenda, o Caio não oferece horário; o Davi sim.
  await page.goto(`/agenda?data=${day}`);
  await expect(page.getByRole("link", { name: "Férias" })).toBeVisible();
  await expect(page.getByRole("link", { name: "Agendar com Caio às 11:00" })).toHaveCount(0);
  await expect(page.getByRole("link", { name: "Agendar com Davi às 11:00" })).toHaveCount(1);

  // Encaixe: recusado sem a marcação própria, aceito com ela.
  await fillAppointment(page, "Caio", day, "14:00", "Rui");
  await expect(page.getByText(/Sem atendimento: Férias/)).toBeVisible();
  await page.getByLabel(/Encaixe fora do expediente/).check();
  await page.getByRole("button", { name: "Agendar" }).click();
  await expect(page.getByText(/Caio não atende neste horário: Férias/)).toBeVisible();
  await page.getByLabel("Encaixar mesmo assim").check();
  // Trocar de dia desmarca.
  await page.fill("[name=date]", addDays(day, 1));
  await expect(page.getByLabel("Encaixar mesmo assim")).not.toBeChecked();
  await page.fill("[name=date]", day);
  await page.getByLabel("Encaixar mesmo assim").check();
  await page.getByRole("button", { name: "Agendar" }).click();
  await page.waitForURL(`**/agenda?data=${day}`);
  await expect(page.getByRole("link", { name: /14:00.*Rui/ })).toBeVisible();
});

test("feriado: sugerido, fecha para todos e reabre ao excluir", async ({ page }) => {
  await barbershop(page);
  // Pula o de hoje, se houver: os horários de hoje podem já ter passado.
  const holiday = upcomingHolidays(addDays(todayISO(), 1), 1)[0];
  await page.goto(`/agenda?data=${holiday.date}`);
  await expect(page.getByText("a agenda está aberta")).toBeVisible();
  await page.getByRole("link", { name: "Fechar neste dia" }).click();
  await expect(page.locator("input[name=description]")).toHaveValue(holiday.name);
  await expect(page.locator("select[name=professionalId]")).toHaveValue("");
  await page.getByRole("button", { name: "Salvar" }).click();
  await page.waitForURL("**/agenda/folgas");
  await expect(page.getByRole("link", { name: "Fechado" })).toBeVisible();

  await page.goto(`/agenda?data=${holiday.date}`);
  await expect(page.getByText("Agenda fechada:")).toBeVisible();
  await expect(page.getByRole("link", { name: /^Agendar com/ })).toHaveCount(0);

  await page.getByRole("link", { name: "Alterar" }).click();
  await page.getByRole("button", { name: "Excluir" }).click();
  await acceptConfirm(page);
  await page.waitForURL("**/agenda/folgas");
  await page.goto(`/agenda?data=${holiday.date}`);
  await expect(page.getByRole("link", { name: /^Agendar com Davi/ }).first()).toBeVisible();
});

test("falta em dia de folga só volta para a agenda com confirmação; aviso repete se o horário mudou", async ({ page, context }) => {
  await barbershop(page);
  const day = addDays(todayISO(), 9);
  await fillAppointment(page, "Caio", day, "10:00", "Marcos");
  await page.getByRole("button", { name: "Agendar" }).click();
  await page.waitForURL(`**/agenda?data=${day}`);

  await page.goto(`/agenda/folgas/nova`);
  await page.locator("select[name=professionalId]").selectOption({ label: "Caio" });
  await page.fill("[name=startDate]", day);
  await page.fill("[name=endDate]", day);
  await page.getByRole("button", { name: "Salvar" }).click();
  await expect(page.getByRole("link", { name: /10:00.*Marcos com Caio/ })).toBeVisible();

  // Em outra aba, o mesmo cliente muda de horário e depois falta.
  const other = await context.newPage();
  await other.goto(`/agenda?data=${day}`);
  await other.getByRole("link", { name: /10:00.*Marcos/ }).click();
  await other.fill("[name=time]", "11:00");
  await other.getByRole("button", { name: "Salvar alterações" }).click();
  await expect(other.getByText(/11:00 às 11:30/)).toBeVisible();

  await page.getByRole("button", { name: "Salvar mesmo assim" }).click();
  await expect(page.getByText(/mudaram de horário depois do aviso anterior/)).toBeVisible();
  await expect(page.getByRole("link", { name: /11:00.*Marcos com Caio/ })).toBeVisible();
  await page.getByRole("button", { name: "Salvar mesmo assim" }).click();
  await page.waitForURL("**/agenda/folgas");

  await other.getByRole("button", { name: "Cliente faltou" }).click();
  const back = other.getByRole("button", { name: "Voltar para agendado" });
  await back.click();
  const dialog = other.getByRole("alertdialog");
  await expect(dialog).toContainText("Caio não atende neste horário: Folga");
  await dialog.locator("[data-cancel]").click();
  await expect(back).toBeEnabled();
  await back.click();
  await acceptConfirm(other);
  await expect(other.getByRole("button", { name: "Cliente faltou" })).toBeVisible();
});
