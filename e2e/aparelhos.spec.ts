import { expect, test, type Page } from "@playwright/test";
import { openCashRegister, signup, uniqueEmail } from "./helpers";

/** Leitor em modo teclado: digita tudo de uma vez e aperta Enter, onde quer que o foco esteja. */
async function scan(page: Page, code: string, end = "Enter") {
  await page.waitForLoadState("networkidle"); // a tela já responde ao teclado
  await page.keyboard.type(code);
  if (end) await page.keyboard.press(end);
}

async function createProduct(page: Page, name: string, barcode: string, price: string) {
  await page.goto("/produtos/novo");
  await page.fill('[name="name"]', name);
  await page.fill('[name="price"]', price);
  await page.fill('[name="stockQty"]', "50");
  await page.locator('[name="name"]').focus();
  // O leitor preenche o código sem sujar o nome nem enviar o formulário.
  await scan(page, barcode);
  await expect(page.locator('[name="barcode"]')).toHaveValue(barcode);
  await expect(page.locator('[name="name"]')).toHaveValue(name);
  await expect(page).toHaveURL(/\/produtos\/novo$/);
  await page.getByRole("button", { name: "Salvar" }).click();
  await page.waitForURL("**/produtos");
}

/** Impressora USB de mentira: guarda os bytes recebidos. */
async function fakeUsbPrinter(page: Page) {
  await page.addInitScript(() => {
    const w = window as unknown as { printed: number[][]; failPrinter: boolean };
    w.printed = [];
    w.failPrinter = false;
    let bytes: number[] = [];
    const device = {
      vendorId: 0x04b8,
      productId: 0x0202,
      productName: "TM-T20 de teste",
      serialNumber: "X1",
      configuration: {
        interfaces: [{ interfaceNumber: 0, alternates: [{ alternateSetting: 0, interfaceClass: 7, endpoints: [{ endpointNumber: 1, direction: "out", type: "bulk" }] }] }],
      },
      async open() {
        if (w.failPrinter) throw new DOMException("Access denied.", "SecurityError");
        bytes = [];
      },
      async close() {
        w.printed.push(bytes);
      },
      async selectConfiguration() {},
      async claimInterface() {},
      async selectAlternateInterface() {},
      async transferOut(_: number, data: Uint8Array) {
        bytes.push(...data);
        return { status: "ok" };
      },
    };
    const usb = Object.assign(new EventTarget(), {
      getDevices: async () => (localStorage.getItem("autorizada") ? [device] : []),
      requestDevice: async () => {
        localStorage.setItem("autorizada", "1");
        return device;
      },
    });
    Object.defineProperty(navigator, "usb", { value: usb, configurable: true });
  });
}

const printed = (page: Page) =>
  page.evaluate(() => (window as unknown as { printed: number[][] }).printed.map((b) => String.fromCharCode(...b)));

test("leitor e teclado: vende sem tocar no mouse", async ({ page }) => {
  await signup(page, { company: "Padaria Leitor", name: "Dono", email: uniqueEmail("leitor"), segment: "padaria" });
  await createProduct(page, "Suco de uva", "7891234567895", "8,50");
  await createProduct(page, "Achocolatado", "036000291452", "4,00");
  await openCashRegister(page);
  await page.goto("/pdv");
  const juice = page.getByLabel("Quantidade de Suco de uva");

  await scan(page, "7891234567895");
  await expect(juice).toHaveValue("1");
  await page.locator("[name=search]").fill("3*");
  await scan(page, "7891234567895");
  await expect(juice).toHaveValue("4");
  // Quantidade digitada na hora, com a leitura logo em seguida: a pausa não pode mudar o resultado.
  let total = 4;
  for (const pause of [0, 120, 600]) {
    await page.waitForTimeout(300);
    await page.locator("[name=search]").focus();
    await page.keyboard.type("3*", { delay: pause && 100 });
    await page.waitForTimeout(pause);
    await scan(page, "7891234567895");
    total += 3;
    await expect(juice, `pausa de ${pause} ms`).toHaveValue(String(total));
  }
  await juice.fill("4");

  // Foco no campo de quantidade, num botão de pagamento e numa lista: nada é digitado nem apertado.
  await page.waitForTimeout(300);
  await juice.focus();
  await scan(page, "7891234567895");
  await expect(juice).toHaveValue("5");
  await page.waitForTimeout(300);
  await page.getByRole("button", { name: "+ Pix" }).focus();
  await scan(page, "0036000291452", ""); // com o zero do EAN-13 e sem Enter no fim
  await expect(page.getByLabel("Quantidade de Achocolatado")).toHaveValue("1");
  await expect(page.getByLabel("Forma de pagamento")).toHaveCount(0);

  await page.waitForTimeout(300);
  await scan(page, "9999999999994");
  await expect(page.getByText("Código 9999999999994 não está cadastrado")).toBeVisible();

  // Só teclado: quantidade, desconto, dinheiro com troco e finalizar.
  await page.keyboard.press("F3");
  await page.keyboard.type("2", { delay: 90 });
  await page.keyboard.press("F4");
  await page.keyboard.type("0,50", { delay: 90 });
  await page.keyboard.press("F6");
  await expect(page.getByLabel("Valor", { exact: true })).toBeFocused();
  await page.keyboard.type("100", { delay: 90 });
  await expect(page.locator("#pdv-pagamento").getByText("R$ 50,00")).toBeVisible(); // 42,50 + 8,00 - 0,50
  await page.keyboard.press("F10");
  await page.keyboard.press("F10"); // aperto duplo não registra duas vendas
  await expect(page.getByText(/Venda nº 1 registrada/)).toBeVisible();
  await expect(page.getByText("Troco: R$ 50,00")).toBeVisible();

  // A próxima leitura já começa outra venda.
  await page.waitForTimeout(300);
  await scan(page, "7891234567895");
  await expect(juice).toHaveValue("1");
  await page.keyboard.press("F7");
  await page.waitForTimeout(300);
  await page.keyboard.press("Enter");
  await expect(page.getByText(/Venda nº 2 registrada/)).toBeVisible();
  await page.keyboard.press("F2");
  await expect(page.locator("[name=search]")).toBeFocused();

  // Setas na grade de produtos.
  await page.keyboard.type("coxinha", { delay: 90 });
  await page.keyboard.press("ArrowDown");
  await page.keyboard.press("Enter");
  await expect(page.getByLabel("Quantidade de Coxinha")).toHaveValue("1");

  // Consulta de preço, inventário e compra.
  await page.goto("/produtos");
  await scan(page, "7891234567895");
  await page.waitForURL("**/produtos?q=7891234567895");
  await expect(page.locator("tbody tr")).toHaveCount(1);
  await page.goto("/estoque/inventario");
  await scan(page, "7891234567895");
  await page.waitForTimeout(300);
  await scan(page, "7891234567895");
  await expect(page.getByLabel("Contado de Suco de uva")).toHaveValue("2");
  await page.goto("/compras/nova");
  for (const code of ["7891234567895", "036000291452", "7891234567895"]) {
    await scan(page, code);
    await page.waitForTimeout(300);
  }
  await expect(page.getByLabel("Quantidade", { exact: true })).toHaveCount(2);
  await expect(page.getByLabel("Quantidade", { exact: true }).first()).toHaveValue("2");
});

test("térmica direta: conecta, testa, imprime sozinha e abre a gaveta só no dinheiro", async ({ page }) => {
  await fakeUsbPrinter(page);
  await signup(page, { company: "Padaria Térmica", name: "Dono", email: uniqueEmail("termica"), segment: "padaria" });
  await openCashRegister(page);
  await page.goto("/pdv");
  await page.getByRole("link", { name: "Aparelhos" }).click();
  await page.getByText("Térmica direta, sem janela de impressão").click();
  await expect(page.getByText("Nenhuma impressora conectada.")).toBeVisible();
  await page.getByRole("button", { name: "Conectar por USB" }).click();
  await expect(page.getByText("TM-T20 de teste: reconhecida.")).toBeVisible();
  await page.getByRole("button", { name: "Imprimir teste" }).click();
  await expect(page.getByText("Enviado. Confira se saiu na impressora.")).toBeVisible();
  expect((await printed(page))[0]).toContain("TESTE DE IMPRESS");
  await scan(page, "7891234567895");
  await expect(page.getByText(/Leitor reconhecido/)).toContainText("7891234567895");
  await page.getByLabel(/Reconhecer o leitor/).uncheck();
  await scan(page, "7891234567895");
  await page.waitForTimeout(300);
  await expect(page.getByText("Reconhecimento desligado neste aparelho.")).toBeVisible();

  await page.goto("/pdv"); // página nova: reconhece sozinha
  const drawer = "\x1bp\x00";
  await page.getByRole("button", { name: /^Coxinha/ }).click();
  await page.keyboard.press("F6");
  await page.keyboard.press("F10");
  await expect(page.getByRole("button", { name: "Imprimir de novo" })).toBeVisible();
  let jobs = await printed(page);
  expect(jobs).toHaveLength(1);
  expect(jobs[0]).toContain("Coxinha");
  expect(jobs[0]).toContain("VALOR A PAGAR");
  expect(jobs[0]).toContain(drawer);

  // Reimpressão e venda no Pix não abrem a gaveta.
  await page.keyboard.press("F10");
  await expect.poll(async () => (await printed(page)).length).toBe(2);
  await page.keyboard.press("F2");
  await page.getByRole("button", { name: /^Coxinha/ }).click();
  await page.keyboard.press("F7");
  await page.keyboard.press("F10");
  await expect.poll(async () => (await printed(page)).length).toBe(3);
  jobs = await printed(page);
  expect(jobs[1]).not.toContain(drawer);
  expect(jobs[2]).not.toContain(drawer);

  // Impressora com problema: a venda fica registrada e a mensagem explica.
  await page.evaluate(() => ((window as unknown as { failPrinter: boolean }).failPrinter = true));
  await page.keyboard.press("F2");
  await page.getByRole("button", { name: /^Coxinha/ }).click();
  await page.keyboard.press("F7");
  await page.keyboard.press("F10");
  await expect(page.getByText(/Venda nº 3 registrada/)).toBeVisible();
  await expect(page.getByText(/não deixou o navegador usar esta impressora/)).toBeVisible();
});

test("impressora instalada: só o cupom vai para o papel, na largura escolhida", async ({ page }) => {
  await page.addInitScript(() => {
    const w = window as unknown as { prints: number };
    w.prints = 0;
    window.print = () => void w.prints++;
  });
  await signup(page, { company: "Padaria Cupom", name: "Dono", email: uniqueEmail("cupom"), segment: "padaria" });
  await openCashRegister(page);
  await page.goto("/aparelhos");
  await page.selectOption("[name=paper]", "58");
  await page.getByLabel("Imprimir o cupom sozinho ao concluir a venda").check();
  await page.goto("/pdv");
  await page.getByRole("button", { name: /^Coxinha/ }).click();
  await page.getByRole("button", { name: "+ Pix" }).click();
  await page.getByRole("button", { name: "Finalizar venda" }).click();
  await expect(page.getByText(/Venda nº 1 registrada/)).toBeVisible();
  await expect.poll(() => page.evaluate(() => (window as unknown as { prints: number }).prints)).toBe(1);

  await page.emulateMedia({ media: "print" });
  await expect(page.getByText("VALOR A PAGAR")).toBeVisible();
  await expect(page.getByText(/Venda nº 1 registrada/)).toBeHidden();
  const width = (await page.locator(".print-sheet [data-paper]").boundingBox())!.width;
  expect(width).toBeCloseTo((48 / 25.4) * 96, 0);
});

test("venda repetida pela rede não imprime nem abre a gaveta de novo", async ({ page }) => {
  await fakeUsbPrinter(page);
  await signup(page, { company: "Padaria Repetição", name: "Dono", email: uniqueEmail("repeticao-gaveta"), segment: "padaria" });
  await openCashRegister(page);
  await page.goto("/aparelhos");
  await page.getByText("Térmica direta, sem janela de impressão").click();
  await page.getByRole("button", { name: "Conectar por USB" }).click();
  await expect(page.getByText("TM-T20 de teste: reconhecida.")).toBeVisible();
  const drawer = "\x1bp\x00";

  for (const auto of [true, false]) {
    await page.evaluate((auto) => {
      const s = JSON.parse(localStorage.getItem("aparelhos") ?? "{}");
      localStorage.setItem("aparelhos", JSON.stringify({ ...s, mode: "direta", auto, drawer: true }));
    }, auto);
    await page.goto("/pdv");
    const before = (await printed(page)).length;
    // A primeira resposta se perde depois de a venda ser gravada; finalizar de novo devolve a mesma venda.
    let dropped = false;
    await page.route("**/pdv", async (route) => {
      const req = route.request();
      if (dropped || req.method() !== "POST" || !req.headers()["next-action"] || !(req.postData() ?? "").includes("requestId")) return route.continue();
      dropped = true;
      await route.fetch();
      await route.abort("connectionreset");
    });
    await page.getByRole("button", { name: /^Coxinha/ }).click();
    await page.getByRole("button", { name: "+ Dinheiro" }).click();
    await page.getByRole("button", { name: "Finalizar venda" }).click();
    await expect(page.getByText(/Sem resposta do servidor/)).toBeVisible();
    await page.unroute("**/pdv");
    await page.getByRole("button", { name: "Finalizar venda" }).click();
    await expect(page.getByText(/já tinha sido gravada na tentativa anterior/)).toBeVisible();
    await page.waitForTimeout(500);
    expect(await printed(page)).toHaveLength(before);

    // Reimpressão manual continua possível e não abre a gaveta.
    await page.getByRole("button", { name: /^Imprimir (cupom|de novo)/ }).click();
    await expect.poll(async () => (await printed(page)).length).toBe(before + 1);
    expect((await printed(page)).at(-1)).not.toContain(drawer);

    // A próxima compra, legítima, volta a ter impressão automática (se ligada) e gaveta no dinheiro.
    await page.getByRole("button", { name: "Nova venda" }).click();
    await page.getByRole("button", { name: /^Coxinha/ }).click();
    await page.getByRole("button", { name: "+ Dinheiro" }).click();
    await page.getByRole("button", { name: "Finalizar venda" }).click();
    await expect(page.getByText(/Venda nº \d+ registrada/)).toBeVisible();
    await expect.poll(async () => (await printed(page)).length).toBe(before + 2);
    expect((await printed(page)).at(-1)).toContain(drawer);
  }
});
