"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { and, asc, eq } from "drizzle-orm";
import { z } from "zod";
import { db, schema } from "@/db";
import { getCurrentCompany, requireSession } from "@/server/auth";
import { importNfePurchase, purchaseByNfeKey } from "@/server/purchases";
import { StockError } from "@/server/stock";
import { hasModule } from "@/lib/segments";
import { isManager } from "@/lib/permissions";
import { parseSupplierNfe, purchaseExtras, suggestProduct, unitCostFor, type SupplierNfe } from "@/lib/nfe-import";
import { parseMoneyToCents, parseQuantity, todayISO } from "@/lib/format";

export type NfePreview = {
  nfe: SupplierNfe;
  freightCents: number;
  discountCents: number;
  /** Produto sugerido para cada item (mesma ordem), ou null. */
  suggestions: (string | null)[];
  duplicate: { id: string; number: number } | null;
  supplierExists: boolean;
  warnings: string[];
};

export type ReadNfeResult = { ok: true; preview: NfePreview } | { ok: false; error: string };

async function manager() {
  const session = await requireSession();
  return isManager(session.role) && hasModule(await getCurrentCompany(), "compras") ? session : null;
}

/** Lê o XML enviado e devolve a prévia, sem gravar nada. */
export async function readNfeAction(form: FormData): Promise<ReadNfeResult> {
  const session = await manager();
  if (!session) return { ok: false, error: "Só o dono ou o gerente importa notas de compra." };
  const file = form.get("xml");
  if (!(file instanceof File) || file.size === 0) return { ok: false, error: "Escolha o arquivo XML da nota." };
  if (file.size > 2 * 1024 * 1024) return { ok: false, error: "Arquivo grande demais para um XML de NF-e (máximo 2 MB)." };
  const parsed = parseSupplierNfe(await file.text());
  if (!parsed.ok) return parsed;
  const nfe = parsed.nfe;

  const p = schema.products;
  const [products, supplier, fiscal, duplicate] = await Promise.all([
    db
      .select({ id: p.id, name: p.name, barcode: p.barcode })
      .from(p)
      .where(and(eq(p.companyId, session.companyId), eq(p.active, true)))
      .orderBy(asc(p.name))
      .limit(5000),
    db
      .select({ id: schema.suppliers.id })
      .from(schema.suppliers)
      .where(and(eq(schema.suppliers.companyId, session.companyId), eq(schema.suppliers.document, nfe.supplier.document)))
      .then((r) => r[0]),
    db
      .select({ cnpj: schema.fiscalSettings.cnpj })
      .from(schema.fiscalSettings)
      .where(eq(schema.fiscalSettings.companyId, session.companyId))
      .then((r) => r[0]),
    purchaseByNfeKey(session.companyId, nfe.key),
  ]);

  const warnings: string[] = [];
  const ownDoc = fiscal?.cnpj?.replace(/\D/g, "");
  if (ownDoc && nfe.buyerDocument && ownDoc !== nfe.buyerDocument) {
    warnings.push("O CNPJ do destinatário desta nota é diferente do CNPJ da sua empresa (Configurações > Nota fiscal). Confira se é a nota certa.");
  }
  if (nfe.otherCents > 0) {
    warnings.push("A nota tem IPI, ST, seguro ou outras despesas além do frete. Elas entram junto com o frete e são divididas no custo dos itens.");
  }

  return {
    ok: true,
    preview: {
      nfe,
      ...purchaseExtras(nfe),
      suggestions: nfe.items.map((it) => suggestProduct(it, products)?.id ?? null),
      duplicate,
      supplierExists: Boolean(supplier),
      warnings,
    },
  };
}

const lineSchema = z.object({
  productId: z.union([z.literal("novo"), z.string().uuid("Escolha o produto de cada item")]),
  quantity: z.string(),
  totalCents: z.number().int().min(0).max(2147483647),
  newName: z.string().optional(),
  newUnit: z.string().optional(),
  newNcm: z.string().nullable().optional(),
  newBarcode: z.string().nullable().optional(),
  sellable: z.boolean().optional(),
  price: z.string().optional(),
});

const importSchema = z.object({
  key: z.string().regex(/^\d{44}$/),
  number: z.string().max(20),
  series: z.string().max(5),
  issueDate: z.string(),
  supplier: z.object({
    document: z.string().regex(/^\d{11,14}$/),
    name: z.string().min(1).max(200),
    tradeName: z.string().max(200).nullable(),
    phone: z.string().max(20).nullable(),
    email: z.string().max(200).nullable(),
  }),
  freightCents: z.number().int().min(0),
  discountCents: z.number().int().min(0),
  lines: z.array(lineSchema).min(1).max(300),
});

export type ImportNfeState = { message?: string };

/** Grava a compra (aberta) com o que a pessoa conferiu na prévia. */
export async function importNfeAction(_prev: ImportNfeState, form: FormData): Promise<ImportNfeState> {
  const session = await manager();
  if (!session) return { message: "Só o dono ou o gerente importa notas de compra." };
  let raw: unknown;
  try {
    raw = JSON.parse(String(form.get("payload") ?? ""));
  } catch {
    return { message: "Não foi possível ler a prévia. Envie o XML de novo." };
  }
  const parsed = importSchema.safeParse(raw);
  if (!parsed.success) return { message: parsed.error.issues[0]?.message ?? "Dados da nota inválidos. Envie o XML de novo." };
  const d = parsed.data;

  const lines = [];
  for (const [i, l] of d.lines.entries()) {
    const quantity = parseQuantity(l.quantity);
    if (!quantity || Number(quantity) <= 0) return { message: `Quantidade inválida no item ${i + 1}.` };
    const priceCents = l.sellable ? parseMoneyToCents(l.price ?? "") : 0;
    if (l.productId === "novo" && l.sellable && (!priceCents || priceCents <= 0)) {
      return { message: `Informe o preço de venda do item ${i + 1} (${l.newName ?? "produto novo"}).` };
    }
    if (Number(quantity) >= 1e11 || unitCostFor(l.totalCents, quantity) > 2147483647) {
      return { message: `Quantidade ou custo acima do limite no item ${i + 1}.` };
    }
    lines.push({
      totalCents: l.totalCents,
      productId: l.productId,
      quantity,
      unitCostCents: unitCostFor(l.totalCents, quantity),
      newProduct:
        l.productId === "novo"
          ? {
              name: (l.newName ?? "").trim(),
              unit: (l.newUnit ?? "UN").toUpperCase().slice(0, 6) || "UN",
              ncm: l.newNcm ?? null,
              barcode: l.newBarcode ?? null,
              sellable: Boolean(l.sellable),
              priceCents: priceCents ?? 0,
            }
          : undefined,
    });
  }

  let id: string;
  try {
    const row = await importNfePurchase(session, {
      key: d.key,
      number: d.number,
      series: d.series,
      issueDate: /^\d{4}-\d{2}-\d{2}$/.test(d.issueDate) ? d.issueDate : todayISO(),
      supplier: d.supplier,
      freightCents: d.freightCents,
      discountCents: d.discountCents,
      lines,
    });
    id = row.id;
  } catch (err) {
    if (err instanceof StockError) return { message: err.message };
    throw err;
  }
  for (const path of ["/compras", "/produtos", "/estoque", "/fornecedores"]) revalidatePath(path, "layout");
  redirect(`/compras/${id}?importada=1`);
}
