import { describe, expect, it } from "vitest";
import { DEFAULT_DEVICE_SETTINGS, parseDeviceSettings } from "@/lib/device-settings";
import { DRAWER_KICK, encodeReceipt, encodeText, pair, toBitmap, wrap } from "@/lib/escpos";
import { sampleReceipt } from "@/lib/receipt-data";
import { findByCode, isGtin, readScan, ScanBuffer } from "@/lib/scanner";

function type(buffer: ScanBuffer, text: string, gap: number, start = 1000) {
  let time = start;
  for (const key of text) buffer.push({ key, time: (time += gap) });
  return time;
}

describe("leitor de código de barras", () => {
  it("reconhece a sequência rápida terminada em Enter ou Tab", () => {
    for (const end of ["Enter", "Tab"]) {
      const b = new ScanBuffer();
      const t = type(b, "7891234567895", 8);
      expect(b.push({ key: end, time: t + 20 }).scan).toBe("7891234567895");
    }
  });

  it("não confunde digitação, tecla segurada nem atalho com leitura", () => {
    const b = new ScanBuffer();
    const t = type(b, "coxinha", 110);
    expect(b.push({ key: "Enter", time: t + 110 }).scan).toBeNull();
    for (let i = 0; i < 10; i++) b.push({ key: "1", time: 5000 + i * 30, repeat: i > 0 });
    expect(b.push({ key: "Enter", time: 5320 }).scan).toBeNull();
    const u = type(b, "123", 8, 9000);
    expect(b.push({ key: "Enter", time: u + 8 }).scan).toBeNull();
    b.push({ key: "v", time: 9900, modified: true });
    expect(b.push({ key: "Enter", time: 9905 }).scan).toBeNull();
  });

  it("separa o que foi digitado antes da leitura e ignora o Shift das maiúsculas", () => {
    const b = new ScanBuffer();
    type(b, "3*", 250);
    b.push({ key: "Shift", time: 3000 });
    const t = type(b, "CAF-01", 10, 3000);
    expect(b.push({ key: "Enter", time: t + 5 }).scan).toBe("CAF-01");
  });

  it("num campo, rajada de digitação não vira leitura, mas o leitor e o EAN continuam valendo", () => {
    const read = (text: string, gap: number) => {
      const b = new ScanBuffer();
      const t = type(b, text, gap);
      return b.push({ key: "Enter", time: t + gap, inField: true }).scan;
    };
    expect(read("1500", 45)).toBeNull();
    expect(read("coxinha", 40)).toBeNull();
    expect(read("CAF-01", 10)).toBe("CAF-01");
    expect(read("7891234567895", 50)).toBe("7891234567895");
  });

  it("um engasgo no meio não corta o código", () => {
    const b = new ScanBuffer();
    b.push({ key: "7", time: 1000 });
    const t = type(b, "891234567895", 8, 1170);
    expect(b.push({ key: "Enter", time: t + 180 }).scan).toBe("7891234567895");
  });

  it("sem Enter no fim, só aceita EAN/UPC válido", () => {
    const b = new ScanBuffer();
    type(b, "7891234567895", 8);
    expect(b.flush()).toBe("7891234567895");
    type(b, "7891234567890", 8);
    expect(b.flush()).toBeNull();
    expect(isGtin("96385074")).toBe(true);
    expect(isGtin("036000291452")).toBe(true);
  });

  it("acha o produto com UPC de 12 ou 13 dígitos, sem misturar códigos internos", () => {
    const items = [{ c: "0036000291452" }, { c: "007" }, { c: "7" }];
    expect(findByCode(items, "036000291452", (i) => [i.c])).toBe(items[0]);
    expect(findByCode(items, "7", (i) => [i.c])).toBe(items[2]);
    expect(findByCode(items, "0007", (i) => [i.c])).toBeUndefined();
    expect(findByCode(items, " ", () => [""])).toBeUndefined();
  });
});

const has = (bytes: Uint8Array, seq: number[]) => Buffer.from(bytes).includes(Buffer.from(seq));

describe("cupom em ESC/POS", () => {
  const receipt = sampleReceipt("Padaria do João", null, "27/12/2026 10:00");

  it("usa a tabela 850 com acentos ou letras simples sem eles", () => {
    expect(encodeText("Pão ç", true)).toEqual([0x50, 0xc6, 0x6f, 0x20, 0x87]);
    expect(Buffer.from(encodeText("Pão ç – R$\u00a04,50 nº", false)).toString("latin1")).toBe("Pao c - R$ 4,50 no");
    expect(encodeText("🍞", true)).toEqual([0x3f]);
  });

  it("texto do cadastro não vira comando da impressora", () => {
    expect(encodeText("\x1bp\x00\n", true)).toEqual([0x20, 0x70, 0x20, 0x20]);
  });

  it("nenhuma linha passa da largura do papel", () => {
    for (const [paper, cols] of [[58, 32], [80, 48]] as const) {
      const long = { ...receipt, items: [{ description: "Bolo de chocolate com cobertura especial de brigadeiro belga ".repeat(2), detail: "1,235 KG x R$ 89,90", total: "R$ 111,03" }] };
      const text = Buffer.from(encodeReceipt(long, { paper, accents: false })).toString("latin1");
      const lines = text.split("\n").map((l) => l.replace(/\x1b@|\x1c\.|\x1b[aEtd!][\s\S]|\x1d![\s\S]|\x1dV[\s\S]{2}/g, ""));
      expect(Math.max(...lines.map((l) => l.length))).toBe(cols);
    }
    expect(wrap("abcdefghij kl", 4)).toEqual(["abcd", "efgh", "ij", "kl"]);
    expect(pair("Total", "R$ 1,00", 16)).toEqual(["Total    R$ 1,00"]);
  });

  it("só abre a gaveta quando pedido, corta o papel e manda o QR Code da nota", () => {
    expect(has(encodeReceipt(receipt, { paper: 80, accents: true }), DRAWER_KICK)).toBe(false);
    const url = "https://www.sefaz.sp.gov.br/qrcode?p=123";
    const nfce = { header: "NFC-e nº 1", lines: [], qrUrl: url, qrSvg: null, note: null };
    const bytes = encodeReceipt({ ...receipt, nfce }, { paper: 80, accents: true, drawer: true });
    expect(has(bytes, DRAWER_KICK)).toBe(true);
    expect(has(bytes, [0x1d, 0x56, 66, 0])).toBe(true);
    expect(has(bytes, [0x1d, 0x28, 0x6b, url.length + 3, 0, 0x31, 0x50, 0x30, ...Buffer.from(url)])).toBe(true);
  });

  it("logo vira pontos pretos e brancos, com transparente em branco", () => {
    const px = new Uint8ClampedArray([0, 0, 0, 255, 255, 255, 255, 255, 0, 0, 0, 0, 0, 0, 0, 255]);
    expect([...toBitmap(px, 4, 1).data]).toEqual([0b10010000]);
  });
});

it("preferências estragadas ou antigas não travam a tela", () => {
  expect(parseDeviceSettings("{oops")).toEqual(DEFAULT_DEVICE_SETTINGS);
  expect(parseDeviceSettings('{"paper":58,"mode":"x","link":{"via":"usb"}}')).toEqual({ ...DEFAULT_DEVICE_SETTINGS, paper: 58 });
});

describe("quantidade digitada antes da leitura", () => {
  const ean = "7891234567895";
  it.each([
    ["", ean, "1"],
    ["", `3*${ean}`, "3"],
    ["3*", ean, "3"],
    ["3", `*${ean}`, "3"],
    ["1", `2*${ean}`, "12"],
    ["0,", `5*${ean}`, "0,5"],
    ["0.5*", ean, "0,5"],
    ["pão", ean, "1"],
    ["3*pão", ean, "1"],
    ["3", ean, "1"],
  ])("campo com %j e leitura %j: quantidade %s", (before, code, qty) => {
    expect(readScan(before, code)).toEqual({ qty, term: ean });
  });
});
