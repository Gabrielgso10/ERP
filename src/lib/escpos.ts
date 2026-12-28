import type { ReceiptData } from "./receipt-data";

/**
 * Cupom em ESC/POS, a linguagem da maioria das impressoras térmicas (Epson e compatíveis).
 * Função pura: devolve os bytes; quem envia é src/components/printer.ts.
 */
export type Bitmap = { width: number; height: number; /** 1 bit por ponto, linhas completadas até um byte. */ data: Uint8Array };
export type EscposOptions = { paper: 58 | 80; accents: boolean; drawer?: boolean; logo?: Bitmap | null };

const ESC = 0x1b;
const GS = 0x1d;

/** Pulso para a gaveta de dinheiro ligada na impressora (conector RJ11, pino 2). */
export const DRAWER_KICK = [ESC, 0x70, 0, 25, 250];

const CP850: Record<string, number> = {
  á: 0xa0, à: 0x85, â: 0x83, ã: 0xc6, ä: 0x84, é: 0x82, è: 0x8a, ê: 0x88, í: 0xa1, ó: 0xa2, ò: 0x95, ô: 0x93, õ: 0xe4, ö: 0x94, ú: 0xa3, ü: 0x81,
  ç: 0x87, ñ: 0xa4, Á: 0xb5, À: 0xb7, Â: 0xb6, Ã: 0xc7, É: 0x90, Ê: 0xd2, Í: 0xd6, Ó: 0xe0, Ô: 0xe2, Õ: 0xe5, Ú: 0xe9, Ü: 0x9a, Ç: 0x80, Ñ: 0xa5,
  º: 0xa7, ª: 0xa6, "°": 0xf8, "·": 0xfa,
};
const PLAIN: Record<string, string> = { "–": "-", "—": "-", "‘": "'", "’": "'", "“": '"', "”": '"', "…": "...", "·": "-", "×": "x", º: "o", ª: "a", "°": "o" };

export function encodeText(text: string, accents: boolean): number[] {
  const out: number[] = [];
  for (const ch of text.normalize("NFC")) {
    const code = ch.codePointAt(0)!;
    // Texto digitado no cadastro nunca pode virar comando da impressora.
    if (code < 0x20 || code === 0x7f || /\s/.test(ch)) out.push(0x20);
    else if (code < 0x7f) out.push(code);
    else if (accents && CP850[ch]) out.push(CP850[ch]);
    else {
      const plain = PLAIN[ch] ?? ch.normalize("NFD").replace(/\p{M}/gu, "");
      for (const c of plain) out.push(c.charCodeAt(0) < 0x7f ? c.charCodeAt(0) : 0x3f);
    }
  }
  return out;
}

export function wrap(text: string, width: number): string[] {
  const lines: string[] = [];
  let line = "";
  for (let word of text.split(/\s+/).filter(Boolean)) {
    if (line && line.length + 1 + word.length > width) {
      lines.push(line);
      line = "";
    }
    while (word.length > width) {
      lines.push(word.slice(0, width));
      word = word.slice(width);
    }
    line = line ? `${line} ${word}` : word;
  }
  if (line) lines.push(line);
  return lines;
}

/** Texto à esquerda e valor à direita; o texto que não couber continua na linha de baixo. */
export function pair(left: string, right: string, width: number): string[] {
  const lines = wrap(left, width - right.length - 1);
  const first = lines.shift() ?? "";
  return [first.padEnd(width - right.length) + right, ...lines];
}

export function encodeReceipt(r: ReceiptData, opts: EscposOptions): Uint8Array {
  const cols = opts.paper === 58 ? 32 : 48;
  const out: number[] = [ESC, 0x40]; // reinicia: descarta configuração de outro programa
  const cmd = (...bytes: number[]) => out.push(...bytes);
  const line = (text = "") => out.push(...encodeText(text, opts.accents), 0x0a);
  const align = (n: 0 | 1) => cmd(ESC, 0x61, n);
  const bold = (on: boolean) => cmd(ESC, 0x45, on ? 1 : 0);
  const rule = () => line("-".repeat(cols));
  const centered = (text: string | null) => text && wrap(text, cols).forEach(line);
  const row = ([l, v]: [string, string]) => pair(l, v, cols).forEach(line);

  if (opts.drawer) cmd(...DRAWER_KICK);
  // Sai do modo de ideogramas (padrão em impressoras importadas) e escolhe a tabela 850, com acentos.
  cmd(0x1c, 0x2e, ESC, 0x74, 2);

  align(1);
  if (opts.logo) {
    const { width, height, data } = opts.logo;
    const bytes = Math.ceil(width / 8);
    cmd(GS, 0x76, 0x30, 0, bytes & 255, bytes >> 8, height & 255, height >> 8);
    for (const b of data) out.push(b);
    line();
  }
  bold(true);
  cmd(GS, 0x21, 0x01); // altura dupla
  centered(r.company.name);
  cmd(GS, 0x21, 0);
  bold(false);
  centered(r.company.legalName);
  centered(r.company.document);
  centered(r.company.address);
  rule();
  bold(true);
  centered(r.title);
  r.notices.forEach(centered);
  bold(false);
  rule();

  align(0);
  for (const i of r.items) {
    wrap(i.description, cols).forEach(line);
    row([`  ${i.detail}`.trimEnd(), i.total]);
  }
  rule();
  r.summary.forEach(row);
  bold(true);
  cmd(GS, 0x21, 0x01);
  row(["VALOR A PAGAR", r.total]);
  cmd(GS, 0x21, 0);
  bold(false);
  r.payments.forEach(row);
  rule();
  r.footer.forEach((f) => wrap(f, cols).forEach(line));

  align(1);
  if (r.nfce) {
    rule();
    centered(r.nfce.header);
    r.nfce.lines.forEach(centered);
    if (r.nfce.qrUrl) {
      const data = [...new TextEncoder().encode(r.nfce.qrUrl)];
      const len = data.length + 3;
      cmd(GS, 0x28, 0x6b, 4, 0, 0x31, 0x41, 0x32, 0); // QR modelo 2
      cmd(GS, 0x28, 0x6b, 3, 0, 0x31, 0x43, opts.paper === 58 ? 4 : 5); // tamanho do ponto
      cmd(GS, 0x28, 0x6b, 3, 0, 0x31, 0x45, 0x31); // correção de erro M
      cmd(GS, 0x28, 0x6b, len & 255, len >> 8, 0x31, 0x50, 0x30, ...data);
      cmd(GS, 0x28, 0x6b, 3, 0, 0x31, 0x51, 0x30);
      line();
    }
    centered(r.nfce.note);
  }
  rule();
  centered("Obrigado pela preferência!");
  // Avança até a guilhotina e corta (quem não tem guilhotina só avança).
  cmd(ESC, 0x64, 3, GS, 0x56, 66, 0);
  return Uint8Array.from(out);
}

/** Imagem RGBA -> preto e branco pontilhado (Floyd-Steinberg), como a impressora térmica precisa. */
export function toBitmap(rgba: Uint8ClampedArray, width: number, height: number): Bitmap {
  const gray = new Float32Array(width * height);
  for (let i = 0; i < gray.length; i++) {
    const a = rgba[i * 4 + 3] / 255;
    const lum = 0.299 * rgba[i * 4] + 0.587 * rgba[i * 4 + 1] + 0.114 * rgba[i * 4 + 2];
    gray[i] = lum * a + 255 * (1 - a);
  }
  const stride = Math.ceil(width / 8);
  const data = new Uint8Array(stride * height);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const i = y * width + x;
      const dark = gray[i] < 128;
      if (dark) data[y * stride + (x >> 3)] |= 0x80 >> (x & 7);
      const err = gray[i] - (dark ? 0 : 255);
      if (x + 1 < width) gray[i + 1] += (err * 7) / 16;
      if (y + 1 < height) {
        if (x > 0) gray[i + width - 1] += (err * 3) / 16;
        gray[i + width] += (err * 5) / 16;
        if (x + 1 < width) gray[i + width + 1] += err / 16;
      }
    }
  }
  return { width, height, data };
}
