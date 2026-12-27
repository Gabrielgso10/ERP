import { expect, type Locator, type Page } from "@playwright/test";
import forge from "node-forge";

export const PASSWORD = "senha12345";

export function uniqueEmail(prefix: string) {
  return `${prefix}-${Date.now()}-${Math.floor(Math.random() * 1e6)}@teste.com`;
}

export async function signup(page: Page, opts: { company: string; name: string; email: string; segment: string }) {
  await page.goto("/cadastro");
  await page.fill("[name=companyName]", opts.company);
  await page.fill("[name=name]", opts.name);
  await page.fill("[name=email]", opts.email);
  await page.fill("[name=password]", PASSWORD);
  await page.getByRole("button", { name: /criar/i }).click();
  await page.waitForURL("**/configurar");
  await page.locator(`input[name=segment][value=${opts.segment}]`).locator("xpath=..").click();
  await page.getByRole("button", { name: "Começar a usar" }).click();
  await page.waitForURL("**/painel**");
}

export async function login(page: Page, email: string, password = PASSWORD) {
  await page.goto("/login");
  await page.fill("[name=email]", email);
  await page.fill("[name=password]", password);
  await page.getByRole("button", { name: "Entrar" }).click();
}

export async function logout(page: Page) {
  await page.context().clearCookies();
}

export async function openCashRegister(page: Page) {
  await page.goto("/caixa");
  await page.fill("[name=opening]", "100,00");
  await page.getByRole("button", { name: "Abrir caixa" }).click();
  await expect(page.getByText(/caixa aberto/i).first()).toBeVisible();
}

/** Certificado A1 autoassinado (só para testar o envio; a SEFAZ recusaria). */
export function selfSignedPfx(cnpj: string, password: string): Buffer {
  const keys = forge.pki.rsa.generateKeyPair(1024);
  const cert = forge.pki.createCertificate();
  cert.publicKey = keys.publicKey;
  cert.serialNumber = "01";
  cert.validity.notBefore = new Date();
  cert.validity.notAfter = new Date(Date.now() + 365 * 86400_000);
  const attrs = [{ name: "commonName", value: `EMPRESA TESTE LTDA:${cnpj}` }];
  cert.setSubject(attrs);
  cert.setIssuer(attrs);
  cert.sign(keys.privateKey, forge.md.sha256.create());
  const p12 = forge.pkcs12.toPkcs12Asn1(keys.privateKey, [cert], password, { algorithm: "3des" });
  return Buffer.from(forge.asn1.toDer(p12).getBytes(), "binary");
}

/** Responde "sim" na janela de confirmação do sistema. */
export async function acceptConfirm(page: Page) {
  await page.getByRole("alertdialog").locator("[data-confirm]").click();
}

/** Escolhe em um campo de busca (combobox): digita e toca na opção. */
export async function choose(field: Locator, text: string, option: string | RegExp = new RegExp(text, "i")) {
  await field.click();
  await field.fill(text);
  await field.page().getByRole("option", { name: option }).first().click();
}
