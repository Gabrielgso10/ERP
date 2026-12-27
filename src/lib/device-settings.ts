import { z } from "zod";

/**
 * Preferências dos aparelhos ligados a ESTE computador ou celular. Ficam no navegador, não na conta:
 * a impressora do balcão não é a mesma do escritório, ainda que a pessoa seja a mesma.
 */
const linkSchema = z.discriminatedUnion("via", [
  z.object({ via: z.literal("usb"), name: z.string(), vendorId: z.number(), productId: z.number(), serial: z.string().nullable() }),
  z.object({ via: z.literal("serial"), name: z.string(), info: z.string() }),
]);

const settingsSchema = z.object({
  mode: z.enum(["sistema", "direta"]).catch("sistema"),
  paper: z.union([z.literal(58), z.literal(80)]).catch(80),
  /** Imprime o cupom sozinho ao concluir a venda. */
  auto: z.boolean().catch(false),
  /** Abre a gaveta nas vendas em dinheiro (só na impressão direta). */
  drawer: z.boolean().catch(true),
  accents: z.boolean().catch(true),
  /** Reconhece o leitor pelo ritmo das teclas. Desligado, ele vale como um teclado comum. */
  scanner: z.boolean().catch(true),
  baud: z.number().int().min(1200).max(921600).catch(9600),
  link: linkSchema.nullable().catch(null),
});

export type DeviceSettings = z.infer<typeof settingsSchema>;
export type PrinterLink = z.infer<typeof linkSchema>;

export const DEFAULT_DEVICE_SETTINGS: DeviceSettings = settingsSchema.parse({});

export function parseDeviceSettings(raw: string | null): DeviceSettings {
  if (!raw) return DEFAULT_DEVICE_SETTINGS;
  try {
    return settingsSchema.parse(JSON.parse(raw));
  } catch {
    return DEFAULT_DEVICE_SETTINGS;
  }
}
