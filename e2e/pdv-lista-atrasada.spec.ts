import http from "node:http";
import type { AddressInfo } from "node:net";
import { expect, test, type Page } from "@playwright/test";
import { Client } from "pg";
import { openCashRegister, signup, uniqueEmail } from "./helpers";

/**
 * Servidor no meio do caminho que segura o final do PDV (os produtos além dos primeiros) até o teste mandar:
 * é a internet lenta, sem depender de tempo. Também sabe cortar a conexão no meio.
 */
async function slowProxy(target: string, marker: string) {
  const held: { release: () => void; cut: () => void }[] = [];
  let hold = true;
  const server = http.createServer((req, res) => {
    const url = new URL(target);
    const headers = { ...req.headers, "accept-encoding": "identity" };
    const up = http.request({ host: url.hostname, port: url.port, path: req.url, method: req.method, headers }, (answer) => {
      res.writeHead(answer.statusCode ?? 500, answer.headers);
      if (!hold || req.method !== "GET" || !req.url?.startsWith("/pdv")) return void answer.pipe(res);
      const parts: Buffer[] = [];
      answer.on("data", (d: Buffer) => parts.push(d));
      answer.on("end", () => {
        const body = Buffer.concat(parts);
        const at = body.indexOf(marker);
        if (at < 0) return void res.end(body);
        // Em HTML o corte cai antes do <script> que traz a lista; na resposta de atualização, no próprio trecho.
        const script = body.lastIndexOf("<script", at);
        const cut = script >= 0 ? script : at;
        res.write(body.subarray(0, cut));
        held.push({ release: () => res.end(body.subarray(cut)), cut: () => res.destroy() });
      });
    });
    up.on("error", () => res.destroy());
    req.pipe(up);
  });
  await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
  const next = async () => {
    await expect.poll(() => held.length).toBeGreaterThan(0);
    return held.shift()!;
  };
  return {
    url: `http://localhost:${(server.address() as AddressInfo).port}`,
    release: async () => (await next()).release(),
    cut: async () => (await next()).cut(),
    stopHolding: () => (hold = false),
    close: () => {
      server.closeAllConnections();
      server.close();
    },
  };
}

async function scan(page: Page, code: string) {
  await page.waitForTimeout(300);
  await page.keyboard.type(code);
  await page.keyboard.press("Enter");
}

const LATE = "2000000000060";
const LATER = "2000000000059";
let company = "";
let proxy: Awaited<ReturnType<typeof slowProxy>>;

test.beforeEach(async ({ page, baseURL }) => {
  const email = uniqueEmail("atrasada");
  await signup(page, { company: "Padaria Lenta", name: "Dono", email, segment: "padaria" });
  const db = new Client({ connectionString: process.env.DATABASE_URL });
  await db.connect();
  await db.query(
    `insert into products (company_id, name, price_cents, stock_qty, unit, barcode)
     select u.company_id, 'Zeta ' || lpad(i::text, 2, '0'), 1000, 10, 'UN', '20000000000' || lpad(i::text, 2, '0')
     from generate_series(1, 60) i, users u where u.email = $1`,
    [email],
  );
  company = (await db.query("select company_id from users where email = $1", [email])).rows[0].company_id;
  await db.end();
  await openCashRegister(page);
  proxy = await slowProxy(baseURL!, LATE);
  await page.goto(`${proxy.url}/pdv`, { waitUntil: "commit" });
  // A tela já responde: um item dos primeiros entra no carrinho.
  // Antes da hidratação o toque pode não pegar: repete só enquanto o item não estiver no carrinho, e espera
  // o bastante entre um toque e outro para não somar dois (a quantidade inicial é conferida abaixo).
  const qty = page.getByLabel("Quantidade de Coxinha");
  await expect(async () => {
    if (!(await qty.isVisible())) await page.getByRole("button", { name: /^Coxinha/ }).click({ timeout: 1000 });
    await expect(qty).toBeVisible({ timeout: 2000 });
  }).toPass();
  await expect(qty).toHaveValue("1");
});
test.afterEach(() => proxy.close());

test("código lido antes de a lista chegar impede finalizar e entra na mesma venda", async ({ page }) => {
  await page.getByRole("button", { name: "+ Dinheiro" }).click();
  await page.getByLabel("Valor", { exact: true }).fill("100");
  await scan(page, LATE);
  await scan(page, "9999999999994");
  await scan(page, LATER);
  await expect(page.getByText("3 leituras esperam")).toBeVisible();

  await page.getByRole("button", { name: "Finalizar venda" }).click();
  await expect(page.getByText(/Ainda falta conferir/)).toBeVisible();
  await page.keyboard.press("F10");
  await expect(page.getByText(/registrada/)).toHaveCount(0);

  await proxy.release();
  await expect(page.getByLabel("Quantidade de Zeta 60")).toHaveValue("1");
  await expect(page.getByLabel("Quantidade de Zeta 59")).toHaveValue("1");
  // A leitura que não existe continua avisada, mesmo com outra certa depois dela.
  await expect(page.getByText(/não está à venda: 9999999999994/)).toBeVisible();
  await expect(page.getByText(/leituras? espera/)).toHaveCount(0);
  await page.getByRole("button", { name: "Finalizar venda" }).click();
  await expect(page.getByText(/Venda nº 1 registrada/)).toBeVisible();
});

test("limpar descarta as leituras pendentes: nada passa para a próxima venda", async ({ page }) => {
  await scan(page, LATE);
  await expect(page.getByText("1 leitura espera")).toBeVisible();
  await page.getByRole("button", { name: "Limpar" }).click();
  await expect(page.getByText(/leituras? espera/)).toHaveCount(0);
  await proxy.release();
  await page.waitForLoadState("load");
  await page.fill("[name=search]", "Zeta 60");
  await expect(page.getByRole("button", { name: /^Zeta 60/ })).toBeVisible();
  await expect(page.getByLabel(/^Quantidade de/)).toHaveCount(0);
});

test("conexão cortada no meio da lista: avisa, guarda a leitura e recupera ao tentar de novo", async ({ page }) => {
  await scan(page, LATE);
  await proxy.cut();
  await expect(page.getByText("A lista de produtos não chegou inteira.")).toBeVisible({ timeout: 20_000 });
  await page.getByRole("button", { name: "Finalizar venda" }).click();
  await expect(page.getByText(/Ainda falta conferir/)).toBeVisible();
  proxy.stopHolding();
  await page.getByRole("button", { name: "Tentar de novo" }).click();
  await expect(page.getByLabel("Quantidade de Zeta 60")).toHaveValue("1");
  await expect(page.getByLabel("Quantidade de Coxinha")).toHaveValue("1");
  await expect(page.getByText("A lista de produtos não chegou inteira.")).toHaveCount(0);
});

/** Outra pessoa muda o preço no cadastro enquanto a venda está aberta. */
async function changePrice(name: string, cents: number) {
  const db = new Client({ connectionString: process.env.DATABASE_URL });
  await db.connect();
  await db.query("update products set price_cents = $1 where company_id = $2 and name = $3", [cents, company, name]);
  await db.end();
}

test("preço mudou no cadastro: não registra, mostra o novo e só vende depois de confirmar, mesmo com a lista atrasada", async ({ page }) => {
  await proxy.release();
  await page.getByRole("button", { name: "Remover Coxinha" }).click();
  await scan(page, LATE);
  await expect(page.getByLabel("Quantidade de Zeta 60")).toHaveValue("1");
  await page.getByRole("button", { name: "+ Dinheiro" }).click();
  await page.getByLabel("Valor", { exact: true }).fill("20");
  await changePrice("Zeta 60", 1500);

  const finish = page.getByRole("button", { name: "Finalizar venda" });
  const cart = page.locator("#pdv-carrinho");
  await finish.click();
  await expect(page.getByText(/não foi registrada: o preço mudou.*Zeta 60 de R\$\s10,00 para R\$\s15,00/)).toBeVisible();
  await expect(cart.getByText(/R\$\s15,00 \/ UN/)).toBeVisible();

  // A lista nova ainda está presa no caminho: tirar e ler de novo traz o preço velho, e a venda é recusada outra vez.
  await page.getByRole("button", { name: "Remover Zeta 60" }).click();
  await scan(page, LATE);
  await expect(cart.getByText(/R\$\s10,00 \/ UN/)).toBeVisible();
  await finish.click();
  await expect(cart.getByText(/R\$\s15,00 \/ UN/)).toBeVisible();
  await expect(page.getByText(/registrada$/)).toHaveCount(0);

  await finish.click();
  await expect(page.getByText(/Venda nº 1 registrada/)).toBeVisible();
  await expect(page.getByText(/Troco: R\$\s5,00/)).toBeVisible();
});

test("quantidade esquecida na busca não passa para a próxima venda", async ({ page }) => {
  await proxy.release();
  const search = page.locator("[name=search]");
  await search.fill("3*");
  await page.getByRole("button", { name: "Limpar" }).click();
  await expect(search).toHaveValue("");
  await scan(page, LATE);
  await expect(page.getByLabel("Quantidade de Zeta 60")).toHaveValue("1");

  // Também depois de uma venda concluída com o prefixo esquecido.
  await page.getByRole("button", { name: "+ Pix" }).click();
  await search.fill("3*");
  await page.getByRole("button", { name: "Finalizar venda" }).click();
  await expect(page.getByText(/Venda nº 1 registrada/)).toBeVisible();
  await scan(page, LATER);
  await expect(page.getByLabel("Quantidade de Zeta 59")).toHaveValue("1");
  // Dentro da mesma venda o prefixo continua valendo.
  await search.fill("3*");
  await scan(page, LATER);
  await expect(page.getByLabel("Quantidade de Zeta 59")).toHaveValue("4");
});
