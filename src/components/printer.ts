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
  selectConfiguration(n: number): Promise<void>;
  claimInterface(n: number): Promise<void>;
  selectAlternateInterface(n: number, alternate: number): Promise<void>;
  transferOut(endpoint: number, data: BufferSource): Promise<{ status?: string }>;
};
type Usb = EventTarget & { getDevices(): Promise<UsbDevice[]>; requestDevice(o: { filters: { classCode?: number }[] }): Promise<UsbDevice> };
type SerialPortLike = {
  writable: WritableStream<Uint8Array> | null;
  getInfo(): { usbVendorId?: number; usbProductId?: number; bluetoothServiceClassId?: number | string };
  open(o: { baudRate: number }): Promise<void>;
  close(): Promise<void>;
};
type Serial = EventTarget & { getPorts(): Promise<SerialPortLike[]>; requestPort(): Promise<SerialPortLike> };

const nav = () => navigator as Navigator & { usb?: Usb; serial?: Serial };

export function directSupport() {
  return { usb: !!nav().usb, serial: !!nav().serial, secure: window.isSecureContext };
}

export class PrinterError extends Error {}

const TIMEOUT_MS = 15_000;

function withTimeout<T>(p: Promise<T>): Promise<T> {
  let timer: ReturnType<typeof setTimeout>;
  const limit = new Promise<never>((_, reject) => {
    timer = setTimeout(
      () => reject(new PrinterError("A impressora não respondeu. Confira se está ligada e com papel antes de imprimir de novo.")),
      TIMEOUT_MS,
    );
  });
  return Promise.race([p, limit]).finally(() => clearTimeout(timer));
}

/** A janela de escolha foi fechada sem escolher nada. */
const isCancel = (e: unknown) => e instanceof DOMException && (e.name === "NotFoundError" || e.name === "AbortError");

/** Pede ao navegador para escolher a impressora. Só funciona a partir de um clique. Devolve false se a pessoa desistir. */
export async function connectPrinter(via: "usb" | "serial"): Promise<boolean> {
  try {
    let link: PrinterLink;
    if (via === "usb") {
      // Classe 7 = impressora; 255 = "do fabricante", usada por várias térmicas.
      const d = await nav().usb!.requestDevice({ filters: [{ classCode: 7 }, { classCode: 0xff }] });
      link = { via, name: d.productName || "Impressora USB", vendorId: d.vendorId, productId: d.productId, serial: d.serialNumber || null };
    } else {
      const info = (await nav().serial!.requestPort()).getInfo();
      link = { via, name: info.bluetoothServiceClassId ? "Impressora Bluetooth" : "Impressora na porta serial", info: JSON.stringify(info) };
    }
    updateDeviceSettings({ mode: "direta", link, auto: true });
    return true;
  } catch (e) {
    if (isCancel(e)) return false;
    throw toPrinterError(e);
  }
}

async function findUsb(link: Extract<PrinterLink, { via: "usb" }>) {
  const same = ((await nav().usb?.getDevices()) ?? []).filter((d) => d.vendorId === link.vendorId && d.productId === link.productId);
  return same.find((d) => (d.serialNumber || null) === link.serial) ?? (link.serial ? undefined : same[0]);
}

async function findSerial(link: Extract<PrinterLink, { via: "serial" }>) {
  return ((await nav().serial?.getPorts()) ?? []).find((p) => JSON.stringify(p.getInfo()) === link.info);
}

/** O navegador ainda tem permissão e enxerga a impressora? (No Bluetooth ele não informa se está ligada.) */
export async function printerPresent(): Promise<boolean> {
  const { link } = getDeviceSettings();
  if (!link) return false;
  return !!(link.via === "usb" ? await findUsb(link) : await findSerial(link));
}

/** Avisa quando um aparelho é ligado ou desligado. */
export function watchPrinters(onChange: () => void): () => void {
  const targets = [nav().usb, nav().serial].filter((t): t is Usb | Serial => !!t);
  for (const t of targets) for (const type of ["connect", "disconnect"]) t.addEventListener(type, onChange);
  return () => {
    for (const t of targets) for (const type of ["connect", "disconnect"]) t.removeEventListener(type, onChange);
  };
}

async function sendUsb(link: Extract<PrinterLink, { via: "usb" }>, bytes: Uint8Array<ArrayBuffer>) {
  const device = await findUsb(link);
  if (!device) throw new PrinterError("Impressora não encontrada. Confira o cabo e se ela está ligada, ou conecte de novo em Aparelhos.");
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
      const res = await device.transferOut(target.endpoint, bytes.slice(i, i + 4096));
      if (res.status && res.status !== "ok") throw new PrinterError("A impressora recusou os dados. Desligue, ligue e tente de novo.");
    }
  } finally {
    await device.close().catch(() => {});
  }
}

async function sendSerial(link: Extract<PrinterLink, { via: "serial" }>, bytes: Uint8Array) {
  const port = await findSerial(link);
  if (!port) throw new PrinterError("Impressora não encontrada. Confira se ela está ligada e pareada, ou conecte de novo em Aparelhos.");
  await port.open({ baudRate: getDeviceSettings().baud });
  try {
    const writer = port.writable!.getWriter();
    await writer.write(bytes);
    // Fechar o fluxo espera tudo sair; fechar só a porta descartaria o fim do cupom.
    await writer.close();
  } finally {
    await port.close().catch(() => {});
  }
}

function toPrinterError(e: unknown): PrinterError {
  if (e instanceof PrinterError) return e;
  console.error(e);
  const name = e instanceof DOMException ? e.name : "";
  if (name === "SecurityError")
    return new PrinterError(
      "O sistema não deixou o navegador usar esta impressora. No Windows isso acontece quando o driver dela está instalado: escolha “Impressora instalada no computador”.",
    );
  if (name === "NetworkError" || name === "InvalidStateError")
    return new PrinterError("Não foi possível falar com a impressora. Confira se está ligada e se outro programa não está usando.");
  return new PrinterError("Falha ao imprimir. Confira a impressora e tente de novo.");
}

/** Um envio de cada vez, abrindo e fechando a conexão: assim duas abas podem usar a mesma impressora. */
let queue: Promise<unknown> = Promise.resolve();

function send(bytes: Uint8Array<ArrayBuffer>): Promise<void> {
  const job = queue.then(async () => {
    const { link } = getDeviceSettings();
    if (!link) throw new PrinterError("Nenhuma impressora conectada. Abra Aparelhos e conecte a sua.");
    try {
      await withTimeout(link.via === "usb" ? sendUsb(link, bytes) : sendSerial(link, bytes));
    } catch (e) {
      throw toPrinterError(e);
    }
  });
  queue = job.catch(() => {});
  return job;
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
