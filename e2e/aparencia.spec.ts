import { expect, test, type Page } from "@playwright/test";
import { acceptConfirm, login, logout, openCashRegister, PASSWORD, signup, uniqueEmail } from "./helpers";

const SVG = (color: string) =>
  Buffer.from(
    `<svg xmlns="http://www.w3.org/2000/svg" width="1600" height="1600"><rect x="300" y="600" width="1000" height="400" rx="60" fill="${color}"/></svg>`,
  );

/** A imagem carregou de verdade (não só existe no HTML). */
async function expectLogo(page: Page, name: string) {
  const logo = page.getByRole("img", { name: `Logo de ${name}` }).locator("visible=true").first();
  await expect(logo).toBeVisible();
  await expect.poll(() => logo.evaluate((img: HTMLImageElement) => img.complete && img.naturalWidth)).toBeGreaterThan(100);
  return logo;
}

test("logo e tema aparecem em todas as telas, na entrada e no cupom, só para a própria empresa", async ({ page, browser }) => {
  const owner = uniqueEmail("marca");
  await signup(page, { company: "Padaria Marca", name: "Dona Marca", email: owner, segment: "padaria" });

  // Sem logo, o menu mostra o espaço reservado que leva até a configuração.
  await page.getByRole("link", { name: "Adicionar a logo da empresa" }).click();
  await page.waitForURL("**/configuracoes#aparencia");

  // Arquivo que não é imagem é recusado com mensagem clara.
  await page.setInputFiles("input[name=logo]", { name: "logo.png", mimeType: "image/png", buffer: Buffer.from("não sou imagem") });
  await expect(page.getByText(/Não deu para abrir esse arquivo/)).toBeVisible();

  await page.setInputFiles("input[name=logo]", { name: "logo.svg", mimeType: "image/svg+xml", buffer: SVG("#c2410c") });
  await expect(page.getByText(/Logo salva/)).toBeVisible();
  const logo = await expectLogo(page, "Padaria Marca");
  // As sobras em volta do desenho foram cortadas: de quadrada para 2,5 por 1.
  expect(await logo.evaluate((i: HTMLImageElement) => i.naturalWidth / i.naturalHeight)).toBeCloseTo(2.5, 1);
  const res = await page.request.get("/logo");
  expect(res.headers()["content-type"]).toBe("image/png");
  expect(res.headers()["x-content-type-options"]).toBe("nosniff");

  // Tema: vale na hora e continua depois de recarregar.
  const root = page.locator("[data-app-theme]");
  await page.getByText("Azul oceano").click();
  await expect(root).toHaveAttribute("data-theme", "oceano");
  await expect(page.getByText("Tema aplicado para toda a equipe.")).toBeVisible();
  await page.reload();
  await expect(root).toHaveAttribute("data-theme", "oceano");

  await openCashRegister(page);
  for (const path of ["/painel", "/pdv", "/vendas", "/produtos", "/clientes", "/estoque", "/financeiro", "/relatorios", "/equipe", "/conta"]) {
    await page.goto(path);
    await expectLogo(page, "Padaria Marca");
    await expect(root).toHaveAttribute("data-theme", "oceano");
  }

  await page.goto("/pdv");
  await page.getByRole("button", { name: /Coxinha/ }).click();
  await page.getByRole("button", { name: "+ Pix" }).click();
  await page.getByRole("button", { name: "Finalizar venda" }).click();
  await page.getByRole("link", { name: "Ver venda" }).click();
  await page.waitForURL(/\/vendas\/[0-9a-f-]{36}$/);
  await page.goto(`${page.url()}/cupom`);
  await expectLogo(page, "Padaria Marca");

  // Celular.
  await page.setViewportSize({ width: 390, height: 780 });
  await page.goto("/pdv");
  await expectLogo(page, "Padaria Marca");
  expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0);

  // Outra empresa, em outro aparelho, não recebe a logo; nem quem nunca entrou.
  const other = await browser.newContext();
  const otherPage = await other.newPage();
  expect((await otherPage.request.get("/logo")).status()).toBe(404);
  await signup(otherPage, { company: "Barbearia Alheia", name: "Dono Alheio", email: uniqueEmail("alheio"), segment: "barbearia" });
  expect((await otherPage.request.get("/logo")).status()).toBe(404);
  await expect(otherPage.locator("[data-app-theme]")).toHaveAttribute("data-theme", "pinho");
  await other.close();

  // Depois de sair, a tela de entrada do aparelho continua com a cara da empresa.
  await page.setViewportSize({ width: 1280, height: 720 });
  await page.goto("/painel");
  await page.getByRole("button", { name: "Sair" }).click();
  await page.waitForURL("**/login");
  await expectLogo(page, "Padaria Marca");
  await login(page, owner);
  await page.waitForURL("**/painel");

  // Removida, a logo some de tudo.
  await page.goto("/configuracoes");
  await page.getByRole("button", { name: "Remover", exact: true }).first().click();
  await acceptConfirm(page);
  await expect(page.getByText("Logo removida.")).toBeVisible();
  expect((await page.request.get("/logo")).status()).toBe(404);
});

test("funcionário vê a logo, mas não tem como trocar", async ({ page }) => {
  const staff = uniqueEmail("caixa-marca");
  await signup(page, { company: "Padaria Equipe", name: "Dona Equipe", email: uniqueEmail("dona"), segment: "padaria" });
  await page.goto("/configuracoes");
  await page.setInputFiles("input[name=logo]", { name: "logo.svg", mimeType: "image/svg+xml", buffer: SVG("#1d4ed8") });
  await expect(page.getByText(/Logo salva/)).toBeVisible();
  await page.goto("/equipe/novo");
  await page.fill("[name=name]", "Caixa Marca");
  await page.fill("[name=email]", staff);
  await page.check("[name=profile][value=atendente]");
  await page.fill("[name=password]", "provisoria1");
  await page.getByRole("button", { name: "Cadastrar" }).click();
  await expect(page.getByText("Acesso criado.")).toBeVisible();

  await logout(page);
  await login(page, staff, "provisoria1");
  await page.waitForURL("**/trocar-senha");
  await expectLogo(page, "Padaria Equipe");
  await page.fill("[name=current]", "provisoria1");
  await page.fill("[name=password]", PASSWORD);
  await page.fill("[name=confirm]", PASSWORD);
  await page.getByRole("button", { name: "Criar senha e entrar" }).click();
  await page.waitForURL("**/painel");
  await expectLogo(page, "Padaria Equipe");
  await page.goto("/configuracoes");
  await page.waitForURL("**/painel");
});
