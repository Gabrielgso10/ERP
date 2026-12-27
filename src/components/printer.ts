"use client";

import { DRAWER_KICK, encodeReceipt, toBitmap, type Bitmap } from "@/lib/escpos";
import type { PrinterLink } from "@/lib/device-settings";
import type { ReceiptData } from "@/lib/receipt-data";
import { getDeviceSettings, updateDeviceSettings } from "./device-settings";

/**
 * Impressão direta na térmica, sem janela de impressão: WebUSB ou Web Serial (USB-serial e Bluetooth pareado).
 * Só o necessário das duas APIs, que ainda não estão nos tipos do TypeScript.
 */
type UsbEndpoint = { endpointNumber: number; direction: "in" | "out"; type: string };
type UsbAlternate = { alternateSetting: number; interfaceClass: number; endpoints: UsbEndpoint[] };
type UsbDevice = {
  vendorId: number;
  productId: number;
  productName?: string | null;
  serialNumber?: string | null;
  configuration: { interfaces: { interfaceNumber: number; alternates: UsbAlternate[] }[] } | null;
  open(): Promise<void>;
  close(): Promise<void>;
  forget?(): Promise<void>;
  selectConfiguration(n: number): Promise<void>;
  claimInterface(n: number): Promise<void>;
  selectAlternateInterface(n: number, alternate: number): Promise<void>;
  transferOut(endpoint: number, data: BufferSource): Promise<{ status?: string; bytesWritten?: number }>;
};
type Usb = EventTarget & { getDevices(): Promise<UsbDevice[]>; requestDevice(o: { filters: { classCode?: number }[] }): Promise<UsbDevice> };
type SerialPortLike = {
  writable: WritableStream<Uint8Array> | null;
  getInfo(): { usbVendorId?: number; usbProductId?: number; bluetoothServiceClassId?: number | string };
  open(o: { baudRate: number }): Promise<void>;
  close(): Promise<void>;
  forget?(): Promise<void>;
};
type Serial = EventTarget & { getPorts(): Promise<SerialPortLike[]>; requestPort(): Promise<SerialPortLike> };

const nav = () => navigator as Navigator & { usb?: Usb; serial?: Serial };

export function directSupport() {
  return { usb: !!nav().usb, serial: !!nav().serial, secure: window.isSecureContext };
}

export class PrinterError extends Error {}

const TIMEOUT_MS = 15_000;
/** Depois que algum dado saiu, não dá para saber o que foi impresso: a pessoa precisa olhar antes de repetir. */
const CHECK_FIRST = "Olhe se o cupom saiu inteiro e se a gaveta abriu antes de imprimir de novo.";

/** A janela de escolha foi fechada sem escolher nada. */
const isCancel = (e: unknown) => e instanceof DOMException && (e.name === "NotFoundError" || e.name === "AbortError");

/** Pede ao navegador para escolher a impressora. Só funciona a partir de um clique. Devolve false se a pessoa desistir. */
export async function connectPrinter(via: "usb" | "serial"): Promise<boolean> {
  try {
    let link: PrinterLink;
    if (via === "usb") {
      // Classe 7 = impressora; 255 = "do fabricante", usada por várias térmicas.
      const d = await nav().usb!.requestDevice({ filters: [{ classCode: 7 }, { classCode: 0xff }] });
      await forgetTwins(await usbMatches(d), d);
      link = { via, name: d.productName || "Impressora USB", vendorId: d.vendorId, productId: d.productId, serial: d.serialNumber || null };
    } else {
      const port = await nav().serial!.requestPort();
      const info = port.getInfo();
      await forgetTwins(await serialMatches(JSON.stringify(info)), port);
      link = { via, name: info.bluetoothServiceClassId ? "Impressora Bluetooth" : "Impressora na porta serial", info: JSON.stringify(info) };
    }
    updateDeviceSettings({ mode: "direta", link, auto: true });
    return true;
  } catch (e) {
    if (isCancel(e)) return false;
    throw toPrinterError(e);
  }
}

async function usbMatches(id: { vendorId: number; productId: number; serialNumber?: string | null }) {
  const all = (await nav().usb?.getDevices()) ?? [];
  return all.filter((d) => d.vendorId === id.vendorId && d.productId === id.productId && (d.serialNumber || null) === (id.serialNumber || null));
}

async function serialMatches(info: string) {
  return ((await nav().serial?.getPorts()) ?? []).filter((p) => JSON.stringify(p.getInfo()) === info);
}

/**
 * Duas impressoras do mesmo modelo podem ser iguais para o navegador (no Bluetooth, sempre são). Quando a
 * pessoa escolhe uma, a autorização das outras iguais é retirada, para o cupom nunca sair na errada.
 */
async function forgetTwins<T extends { forget?(): Promise<void> }>(matches: T[], chosen: T) {
  for (const other of matches) if (other !== chosen) await other.forget?.();
}

function onlyOne<T>(matches: T[]): T {
  if (matches.length > 1)
    throw new PrinterError("Há mais de uma impressora igual autorizada e não dá para saber qual usar. Abra Aparelhos e conecte de novo a do cupom.");
  if (!matches[0])
    throw new PrinterError("Impressora não encontrada. Confira o cabo ou o Bluetooth e se ela está ligada, ou conecte de novo em Aparelhos.");
  return matches[0];
}

const matchesOf = (link: PrinterLink): Promise<unknown[]> =>
  link.via === "usb" ? usbMatches({ ...link, serialNumber: link.serial }) : serialMatches(link.info);

export type PrinterPresence = "missing" | "ambiguous" | "found";

/** O navegador ainda tem permissão e enxerga a impressora? (No Bluetooth ele não informa se está ligada.) */
export async function printerPresence(): Promise<PrinterPresence> {
  const { link } = getDeviceSettings();
  const count = link ? (await matchesOf(link)).length : 0;
  return count === 0 ? "missing" : count > 1 ? "ambiguous" : "found";
}

/** Avisa quando um aparelho é ligado ou desligado. */
export function watchPrinters(onChange: () => void): () => void {
  const targets = [nav().usb, nav().serial].filter((t): t is Usb | Serial => !!t);
  for (const t of targets) for (const type of ["connect", "disconnect"]) t.addEventListener(type, onChange);
  return () => {
    for (const t of targets) for (const type of ["connect", "disconnect"]) t.removeEventListener(type, onChange);
  };
}

/** Um envio em andamento. `cancel` derruba a conexão, o que faz o envio preso terminar com erro. */
type Job = { started: boolean; cancel?: () => Promise<unknown> };

async function sendUsb(link: Extract<PrinterLink, { via: "usb" }>, bytes: Uint8Array<ArrayBuffer>, job: Job) {
  const device = onlyOne(await usbMatches({ ...link, serialNumber: link.serial }));
  job.cancel = () => device.close();
  await device.open();
  try {
    if (!device.configuration) await device.selectConfiguration(1);
    const outputs = (device.configuration?.interfaces ?? []).flatMap((i) =>
      i.alternates.flatMap((a) =>
        a.endpoints.filter((e) => e.direction === "out" && e.type === "bulk").map((e) => ({ number: i.interfaceNumber, alt: a, endpoint: e.endpointNumber })),
      ),
    );
    const target = outputs.find((o) => o.alt.interfaceClass === 7) ?? outputs[0];
    if (!target) throw new PrinterError("Este aparelho USB não parece ser uma impressora.");
    await device.claimInterface(target.number);
    if (target.alt.alternateSetting) await device.selectAlternateInterface(target.number, target.alt.alternateSetting);
    for (let i = 0; i < bytes.length; i += 4096) {
      const chunk = bytes.slice(i, i + 4096);
      job.started = true;
      const res = await device.transferOut(target.endpoint, chunk);
      if ((res.status && res.status !== "ok") || (res.bytesWritten != null && res.bytesWritten !== chunk.length))
        throw new PrinterError(`A impressora não recebeu o cupom inteiro. ${CHECK_FIRST}`);
    }
  } finally {
    await device.close().catch(() => {});
  }
}

async function sendSerial(link: Extract<PrinterLink, { via: "serial" }>, bytes: Uint8Array, job: Job) {
  const port = onlyOne(await serialMatches(link.info));
  await port.open({ baudRate: getDeviceSettings().baud });
  try {
    const writer = port.writable!.getWriter();
    job.cancel = () => writer.abort();
    job.started = true;
    await writer.write(bytes);
    // Fechar o fluxo espera tudo sair; fechar só a porta descartaria o fim do cupom.
    await writer.close();
  } finally {
    await port.close().catch(() => {});
  }
}

function toPrinterError(e: unknown, started = false): PrinterError {
  if (e instanceof PrinterError) return e;
  console.error(e);
  if (started) return new PrinterError(`A conexão com a impressora caiu no meio do envio. ${CHECK_FIRST}`);
  const name = e instanceof DOMException ? e.name : "";
  if (name === "SecurityError")
    return new PrinterError(
      "O sistema não deixou o navegador usar esta impressora. No Windows isso acontece quando o driver dela está instalado: escolha “Impressora instalada no computador”.",
    );
  if (name === "NetworkError" || name === "InvalidStateError")
    return new PrinterError("Não foi possível falar com a impressora. Confira se está ligada e se outro programa não está usando.");
  return new PrinterError("Falha ao imprimir. Confira a impressora e tente de novo.");
}

/**
 * Um envio de cada vez, abrindo e fechando a conexão: assim duas abas podem usar a mesma impressora.
 * No tempo esgotado a conexão é derrubada, mas a fila só libera quando o envio preso termina de fato;
 * até lá, um novo pedido é recusado em vez de sair em dobro ou misturado.
 */
let queue: Promise<unknown> = Promise.resolve();
let stuck = false;

async function send(bytes: Uint8Array<ArrayBuffer>): Promise<void> {
  if (stuck) throw new PrinterError(`O envio anterior ainda está preso na impressora. Desligue e ligue a impressora. ${CHECK_FIRST}`);
  const { link } = getDeviceSettings();
  if (!link) throw new PrinterError("Nenhuma impressora conectada. Abra Aparelhos e conecte a sua.");

  const job: Job = { started: false };
  let timer: ReturnType<typeof setTimeout> | undefined;
  let expire: (e: PrinterError) => void = () => {};
  const expired = new Promise<never>((_, reject) => (expire = reject));
  const work = queue.then(() => {
    if (stuck) throw new PrinterError(`O envio anterior ficou preso na impressora. ${CHECK_FIRST}`);
    timer = setTimeout(() => {
      stuck = true;
      expire(new PrinterError(`A impressora não respondeu e o cupom pode ter saído em parte. Confira se está ligada e com papel. ${CHECK_FIRST}`));
      void job.cancel?.().catch(() => {});
    }, TIMEOUT_MS);
    return link.via === "usb" ? sendUsb(link, bytes, job) : sendSerial(link, bytes, job);
  });
  queue = work
    .catch(() => {})
    .then(() => {
      clearTimeout(timer);
      stuck = false;
    });
  try {
    await Promise.race([work, expired]);
  } catch (e) {
    throw toPrinterError(e, job.started);
  }
}

export const openDrawer = () => send(Uint8Array.from(DRAWER_KICK));

async function loadLogo(version: string, paper: 58 | 80): Promise<Bitmap | null> {
  try {
    const img = new Image();
    img.src = `/logo?v=${version}`;
    await img.decode();
    const scale = Math.min((paper === 58 ? 256 : 384) / img.naturalWidth, 160 / img.naturalHeight, 1);
    const canvas = document.createElement("canvas");
    canvas.width = Math.max(1, Math.round(img.naturalWidth * scale));
    canvas.height = Math.max(1, Math.round(img.naturalHeight * scale));
    const ctx = canvas.getContext("2d")!;
    ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
    return toBitmap(ctx.getImageData(0, 0, canvas.width, canvas.height).data, canvas.width, canvas.height);
  } catch {
    return null; // Sem a logo o cupom sai do mesmo jeito.
  }
}

export async function printDirect(receipt: ReceiptData, drawer = false): Promise<void> {
  const { paper, accents } = getDeviceSettings();
  const logo = receipt.company.logoVersion ? await loadLogo(receipt.company.logoVersion, paper) : null;
  await send(encodeReceipt(receipt, { paper, accents, drawer, logo }) as Uint8Array<ArrayBuffer>);
}
