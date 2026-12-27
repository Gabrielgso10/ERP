import { expect, test } from "@playwright/test";
import { login, logout, openCashRegister, PASSWORD, selfSignedPfx, signup, uniqueEmail } from "./helpers";

test.describe.configure({ mode: "serial" });

const owner = uniqueEmail("dono");
const staff = uniqueEmail("caixa");

test("padaria: cadastro, caixa, venda, nota em simulação e cupom", async ({ page }) => {
  await signup(page, { company: "Padaria E2E", name: "Dono Teste", email: owner, segment: "padaria" });
  await expect(page.getByRole("heading", { name: /Olá, Dono/ })).toBeVisible();

  // Configuração fiscal em simulação (sem certificado).
  await page.goto("/configuracoes/fiscal");
  await page.selectOption("[name=environment]", "simulacao");
  await page.check("[name=nfceEnabled]");
  await page.fill("[name=legalName]", "PADARIA E2E LTDA");
  await page.fill("[name=cnpj]", "11.222.333/0001-81");
  await page.fill("[name=stateRegistration]", "123456789012");
  await page.fill("[name=street]", "Rua das Flores");
  await page.fill("[name=number]", "100");
  await page.fill("[name=district]", "Centro");
  await page.fill("[name=city]", "São Paulo");
  await page.fill("[name=state]", "SP");
  await page.fill("[name=zipCode]", "01001-000");
  await page.fill("[name=cityIbge]", "3550308");
  await page.fill("[name=defaultNcm]", "19052090");
  await page.getByRole("button", { name: "Salvar configuração fiscal" }).click();
  await expect(page.getByText("Configuração fiscal salva.")).toBeVisible();
  await page.reload();
  await expect(page.getByText("NFC-e: tudo certo.")).toBeVisible();

  // Venda no PDV.
  await openCashRegister(page);
  await page.goto("/pdv");
  await page.getByRole("button", { name: /Coxinha/ }).click();
  await page.getByRole("button", { name: /Sonho/ }).click();
  await page.getByRole("button", { name: "+ Pix" }).click();
  await page.getByRole("button", { name: "Finalizar venda" }).click();
  await expect(page.getByText(/Venda nº \d+ registrada/)).toBeVisible();
  await page.getByRole("link", { name: "Ver venda" }).click();

  // Emite a NFC-e em simulação.
  await page.getByRole("button", { name: "Emitir NFC-e" }).click();
  await expect(page.getByText("Simulada")).toBeVisible();
  await expect(page.getByRole("button", { name: "Emitir NFC-e" })).toHaveCount(0);

  // Baixa os dados montados da nota.
  const [download] = await Promise.all([page.waitForEvent("download"), page.getByRole("link", { name: /Baixar dados/ }).click()]);
  expect(download.suggestedFilename()).toMatch(/^nfce-1-1-simulacao\.json$/);

  // Cupom para impressão.
  const saleUrl = page.url();
  await page.goto(saleUrl + "/cupom");
  await expect(page.getByText("VALOR A PAGAR")).toBeVisible();
  await expect(page.getByText(/SEM VALOR FISCAL/)).toBeVisible();

  // Lista de notas.
  await page.goto("/notas");
  await expect(page.getByRole("cell", { name: /NFC-e 1\/1/ })).toBeVisible();

  await page.goto(saleUrl);
  await page.getByRole("button", { name: "Cancelar nota", exact: true }).click();
  await page.fill('[name="reason"]', "Cancelamento em simulação");
  await page.getByRole("button", { name: "Confirmar cancelamento" }).click();
  await expect(page.getByText("Motivo do cancelamento: Cancelamento em simulação")).toBeVisible();
  await expect(page.getByRole("button", { name: "Cancelar nota", exact: true })).toHaveCount(0);
});

test("homologação com certificado: carrega o emissor real e registra a resposta", async ({ page }) => {
  test.skip(process.env.E2E_HOMOLOGACAO !== "1", "O envio ao serviço externo exige autorização explícita.");
  await login(page, owner);
  await page.waitForURL("**/painel");
  await page.goto("/configuracoes/fiscal");
  await page.setInputFiles("[name=certificate]", {
    name: "a1.pfx",
    mimeType: "application/x-pkcs12",
    buffer: selfSignedPfx("11222333000181", "1234"),
  });
  await page.fill("form:has([name=certificate]) [name=password]", "1234");
  await page.getByRole("button", { name: "Enviar certificado" }).click();
  await expect(page.getByText(/Certificado de EMPRESA TESTE LTDA:11222333000181 salvo/)).toBeVisible();

  await page.selectOption("[name=environment]", "homologacao");
  await page.fill("[name=cscId]", "1");
  await page.fill("[name=csc]", "TOKEN-CSC-DE-TESTE-123");
  await page.getByRole("button", { name: "Salvar configuração fiscal" }).click();
  await expect(page.getByText("Configuração fiscal salva.")).toBeVisible();

  await page.goto("/pdv");
  await page.getByRole("button", { name: /Coxinha/ }).click();
  await page.getByRole("button", { name: "+ Dinheiro" }).click();
  await page.getByRole("button", { name: "Finalizar venda" }).click();
  await page.getByRole("link", { name: "Ver venda" }).click();
  await page.getByRole("button", { name: "Emitir NFC-e" }).click();
  // Com certificado autoassinado a SEFAZ recusa; sem comunicação (rede bloqueada), a nota sai em
  // contingência off-line. Nos dois casos o caminho real (montagem + assinatura) roda.
  const status = page.getByText(/^(Rejeitada|Autorizada|Contingência \(falta transmitir\))$/).first();
  await expect(status).toBeVisible({ timeout: 45_000 });
  // A biblioteca precisa ter aberto o certificado e assinado: o erro, se houver, é da comunicação com a SEFAZ.
  await expect(page.getByText(/Erro ao inicializar|Erro ao ler o certificado/)).toHaveCount(0);

  if ((await status.textContent())?.startsWith("Contingência")) {
    const saleUrl = page.url();
    // Cupom vale para o cliente, com o aviso e o QR Code da nota assinada.
    await page.goto(`${saleUrl}/cupom`);
    await expect(page.getByText("EMITIDA EM CONTINGÊNCIA - Pendente de autorização")).toBeVisible();
    await expect(page.locator("svg").first()).toBeVisible();
    // O painel avisa do prazo.
    await page.goto("/painel");
    await expect(page.getByText(/1 NFC-e em contingência/)).toBeVisible();
    // A lista de notas avisa e deixa transmitir; sem rede, continua pendente (não perde a nota).
    await page.goto("/notas");
    await expect(page.getByText(/1 NFC-e em contingência/)).toBeVisible();
    await page.getByRole("button", { name: "Transmitir pendentes" }).click();
    await expect(page.getByText(/Transmissão: /)).toBeVisible({ timeout: 45_000 });
    // Emitir de novo não cria outra nota para a mesma venda.
    await page.goto(saleUrl);
    await expect(page.getByRole("button", { name: "Emitir NFC-e" })).toHaveCount(0);
  }
});

test("equipe: funcionário com senha provisória, troca no 1º acesso e não vê gestão", async ({ page }) => {
  await login(page, owner);
  await page.waitForURL("**/painel");
  await page.goto("/equipe/novo");
  await page.fill("[name=name]", "Caixa Teste");
  await page.fill("[name=email]", staff);
  await page.check("[name=profile][value=atendente]");
  await page.fill("[name=password]", "provisoria1");
  await page.getByRole("button", { name: "Cadastrar" }).click();
  await expect(page.getByText("Acesso criado.")).toBeVisible();
  await expect(page.getByText("Aguardando 1º acesso")).toBeVisible();

  await logout(page);
  await login(page, staff, "provisoria1");
  await page.waitForURL("**/trocar-senha");
  await page.fill("[name=current]", "provisoria1");
  await page.fill("[name=password]", PASSWORD);
  await page.fill("[name=confirm]", PASSWORD);
  await page.getByRole("button", { name: "Criar senha e entrar" }).click();
  await page.waitForURL("**/painel");

  const menu = page.getByRole("navigation", { name: "Menu principal" }).first();
  await expect(menu.getByRole("link", { name: "Vender (balcão)" })).toBeVisible();
  await expect(menu.getByRole("link", { name: "Financeiro" })).toHaveCount(0);
  await expect(menu.getByRole("link", { name: "Equipe" })).toHaveCount(0);
  await page.goto("/financeiro");
  await page.waitForURL("**/painel");
  await page.goto("/equipe");
  await page.waitForURL("**/painel");
  // Funcionário consulta produtos, mas não cadastra, não altera preço e não exclui.
  await page.goto("/produtos/novo");
  await page.waitForURL("**/painel");
  await page.goto("/produtos");
  await expect(page.getByRole("link", { name: "Novo produto" })).toHaveCount(0);
  await page.locator("table a").first().click();
  await expect(page.getByText("Seu acesso é só de consulta a este cadastro.")).toBeVisible();
  await expect(page.getByRole("button", { name: /Excluir/ })).toHaveCount(0);
});

test("dono desativa o funcionário e a sessão dele cai na hora", async ({ browser }) => {
  const staffCtx = await browser.newContext();
  const staffPage = await staffCtx.newPage();
  await login(staffPage, staff);
  await staffPage.waitForURL("**/painel");

  const ownerCtx = await browser.newContext();
  const ownerPage = await ownerCtx.newPage();
  await login(ownerPage, owner);
  await ownerPage.waitForURL("**/painel");
  await ownerPage.goto("/equipe");
  await ownerPage.getByRole("link", { name: "Caixa Teste" }).click();
  await ownerPage.uncheck("[name=active]");
  await ownerPage.getByRole("button", { name: "Salvar" }).click();
  await expect(ownerPage.getByText("Alterações salvas.")).toBeVisible();

  await staffPage.goto("/pdv");
  await staffPage.waitForURL("**/login");
  await login(staffPage, staff);
  await expect(staffPage.getByText(/acesso foi desativado/)).toBeVisible();
  await staffCtx.close();
  await ownerCtx.close();
});

test("login bloqueia depois de 5 senhas erradas", async ({ page }) => {
  for (let i = 0; i < 5; i++) {
    await login(page, owner, "senhaerrada1");
    await expect(page.getByText("E-mail ou senha incorretos")).toBeVisible();
  }
  await login(page, owner);
  await expect(page.getByText(/Muitas tentativas erradas/)).toBeVisible();
});
