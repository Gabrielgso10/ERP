import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

/** Impressoras de mentira: cada teste decide como o envio se comporta. */
type Behaviour = "ok" | "short" | "stall" | "hang" | "drop";
const tick = () => vi.advanceTimersByTimeAsync(0);

function usbDevice(behaviour: Behaviour, serialNumber: string | null = null) {
  let release: ((e: Error) => void) | undefined;
  const device = {
    vendorId: 1,
    productId: 2,
    productName: "Térmica",
    serialNumber,
    behaviour,
    sent: 0,
    forget: vi.fn(async () => {}),
    configuration: { interfaces: [{ interfaceNumber: 0, alternates: [{ alternateSetting: 0, interfaceClass: 7, endpoints: [{ endpointNumber: 1, direction: "out", type: "bulk" }] }] }] },
    open: async () => {},
    // "stall" solta o envio preso quando a conexão cai; "hang" nem assim.
    close: async () => {
      if (device.behaviour === "stall") release?.(new DOMException("aborted", "AbortError"));
    },
    selectConfiguration: async () => {},
    claimInterface: async () => {},
    selectAlternateInterface: async () => {},
    transferOut: async (_: number, data: Uint8Array) => {
      device.sent++;
      if (device.behaviour === "drop") throw new DOMException("lost", "NetworkError");
      if (device.behaviour === "stall" || device.behaviour === "hang") return new Promise<never>((_, reject) => (release = reject));
      return { status: "ok", bytesWritten: device.behaviour === "short" ? data.length - 1 : data.length };
    },
    release: () => release?.(new DOMException("aborted", "AbortError")),
  };
  return device;
}

let printer: typeof import("@/components/printer");
let settings: typeof import("@/components/device-settings");

async function setup(nav: object) {
  vi.stubGlobal("navigator", nav);
  vi.resetModules();
  printer = await import("@/components/printer");
  settings = await import("@/components/device-settings");
}
const withUsb = (devices: ReturnType<typeof usbDevice>[]) =>
  setup({ usb: { getDevices: async () => devices.filter((d) => !d.forget.mock.calls.length), requestDevice: async () => devices[0] } });

beforeEach(() => {
  vi.useFakeTimers();
  vi.spyOn(console, "error").mockImplementation(() => {});
  const store = new Map<string, string>();
  vi.stubGlobal("localStorage", { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => store.set(k, v) });
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("envio por USB", () => {
  it("tempo esgotado: avisa que o resultado é incerto e só libera a fila quando o envio preso termina", async () => {
    const d = usbDevice("hang");
    await withUsb([d]);
    await printer.connectPrinter("usb");
    const first = printer.openDrawer().catch((e: Error) => e.message);
    await tick();
    const queued = printer.openDrawer().catch((e: Error) => e.message);
    await vi.advanceTimersByTimeAsync(15_000);
    expect(await first).toMatch(/pode ter saído em parte.*Olhe se o cupom saiu inteiro e se a gaveta abriu/);
    await expect(printer.openDrawer()).rejects.toThrow(/anterior ainda está preso/);
    expect(d.sent).toBe(1);

    d.behaviour = "ok";
    d.release();
    await queued;
    await printer.openDrawer();
    expect(d.sent).toBe(3);
  });

  it("derrubar a conexão no tempo esgotado solta o envio preso", async () => {
    const d = usbDevice("stall");
    await withUsb([d]);
    await printer.connectPrinter("usb");
    const first = printer.openDrawer().catch((e: Error) => e.message);
    await vi.advanceTimersByTimeAsync(15_000);
    expect(await first).toMatch(/pode ter saído em parte/);
    d.behaviour = "ok";
    await expect(printer.openDrawer()).resolves.toBeUndefined();
  });

  it("gravação parcial ou queda no meio nunca conta como cupom completo", async () => {
    for (const [behaviour, message] of [["short", /não recebeu o cupom inteiro/], ["drop", /caiu no meio do envio/]] as const) {
      await withUsb([usbDevice(behaviour)]);
      await printer.connectPrinter("usb");
      await expect(printer.openDrawer()).rejects.toThrow(message);
    }
  });

  it("duas impressoras iguais: não escolhe por conta própria; conectar de novo resolve", async () => {
    const [a, b] = [usbDevice("ok"), usbDevice("ok")];
    await withUsb([a, b]);
    settings.updateDeviceSettings({ mode: "direta", link: { via: "usb", name: "Térmica", vendorId: 1, productId: 2, serial: null } });
    expect(await printer.printerPresence()).toBe("ambiguous");
    await expect(printer.openDrawer()).rejects.toThrow(/mais de uma impressora igual/);
    expect(a.sent + b.sent).toBe(0);
    await printer.connectPrinter("usb");
    expect(b.forget).toHaveBeenCalled();
    expect(await printer.printerPresence()).toBe("found");
    await printer.openDrawer();
    expect([a.sent, b.sent]).toEqual([1, 0]);
  });

  it("número de série separa as iguais", async () => {
    const [a, b] = [usbDevice("ok", "A"), usbDevice("ok", "B")];
    await withUsb([b, a]);
    await printer.connectPrinter("usb");
    await printer.openDrawer();
    expect([a.sent, b.sent]).toEqual([0, 1]);
    expect(a.forget).not.toHaveBeenCalled();
  });
});

describe("envio por serial e Bluetooth", () => {
  function serialPort(mode: "ok" | "stall") {
    const written: number[] = [];
    const port = {
      written,
      mode,
      closed: 0,
      writable: null as WritableStream<Uint8Array> | null,
      getInfo: () => ({ bluetoothServiceClassId: 0x1101 }),
      forget: vi.fn(async () => {}),
      open: async () => {
        port.writable = new WritableStream({
          write: (chunk, controller) =>
            port.mode === "ok" ? void written.push(...chunk) : new Promise((_, reject) => controller.signal.addEventListener("abort", () => reject(new Error("aborted")))),
        });
      },
      close: async () => void port.closed++,
    };
    return port;
  }

  it("envia tudo e fecha a porta", async () => {
    const p = serialPort("ok");
    await setup({ serial: { getPorts: async () => [p], requestPort: async () => p } });
    await printer.connectPrinter("serial");
    await printer.openDrawer();
    expect(p.written).toEqual([0x1b, 0x70, 0, 25, 250]);
    expect(p.closed).toBe(1);
  });

  it("envio preso é derrubado no tempo esgotado e a próxima impressão funciona", async () => {
    const p = serialPort("stall");
    await setup({ serial: { getPorts: async () => [p], requestPort: async () => p } });
    await printer.connectPrinter("serial");
    const first = printer.openDrawer().catch((e: Error) => e.message);
    await vi.advanceTimersByTimeAsync(15_000);
    expect(await first).toMatch(/pode ter saído em parte/);
    p.mode = "ok";
    await printer.openDrawer();
    expect(p.written).toHaveLength(5);
  });
});
