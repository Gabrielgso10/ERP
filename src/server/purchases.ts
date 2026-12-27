import "server-only";
import { calculateReceipt } from "@/lib/receipts";
import { randomUUID } from "node:crypto";
import { and, asc, desc, eq, inArray, sql, type SQL } from "drizzle-orm";
import { db, schema } from "@/db";
import type { PurchaseStatus } from "@/db/schema";
import type { SessionPayload } from "@/lib/session";
import { buildPayables, landedUnitCosts, purchaseInputSchema, purchaseTotals, receiveSchema, type PurchaseInput } from "@/lib/stock";
import { fromPage, type Page } from "./paging";
import { applyStockMove, lockProducts, StockError, type Tx } from "./stock";

const pu = schema.purchases;
const pi = schema.purchaseItems;

/** Categoria das contas a pagar geradas por compras: a do segmento que fala de fornecedor/insumo. */
async function purchaseCategory(tx: Tx, companyId: string) {
  const rows = await tx
    .select({ name: schema.categories.name })
    .from(schema.categories)
    .where(and(eq(schema.categories.companyId, companyId), eq(schema.categories.kind, "pagar")))
    .orderBy(asc(schema.categories.position));
  const names = rows.map((r) => r.name);
  return names.find((n) => /fornecedor|mercadoria/i.test(n)) ?? names.find((n) => /insumo/i.test(n)) ?? "Fornecedores / mercadorias";
}

async function buildLines(tx: Tx, companyId: string, input: ReturnType<typeof purchaseInputSchema.parse>, invoiceTotals?: (number | undefined)[]) {
  const ids = [...new Set(input.items.map((i) => i.productId))];
  const products = await tx
    .select({ id: schema.products.id, name: schema.products.name, unit: schema.products.unit })
    .from(schema.products)
    .where(and(eq(schema.products.companyId, companyId), inArray(schema.products.id, ids)));
  const map = new Map(products.map((x) => [x.id, x]));
  const lines = input.items.map((it, position) => {
    const prod = map.get(it.productId);
    if (!prod) throw new StockError("Um dos produtos não existe mais.");
    return { productId: prod.id, description: prod.name, unit: prod.unit, quantity: it.quantity, unitCostCents: it.unitCost, position };
  });
  const totals = purchaseTotals(lines.map((line, i) => ({ ...line, invoiceTotalCents: invoiceTotals?.[i] })), input.freight, input.discount);
  if (totals.totalCents > 2147483647 || totals.subtotalCents > 2147483647) throw new StockError("Valor da compra acima do limite.");
  if (totals.error) throw new StockError(totals.error);
  return { lines: lines.map((l, i) => ({ ...l, totalCents: totals.lines[i] })), totals };
}

async function validSupplier(tx: Tx, companyId: string, id: string | null) {
  if (!id) return null;
  const [s] = await tx
    .select({ id: schema.suppliers.id })
    .from(schema.suppliers)
    .where(and(eq(schema.suppliers.companyId, companyId), eq(schema.suppliers.id, id)));
  if (!s) throw new StockError("Fornecedor não encontrado.");
  return s.id;
}

function parseInput(raw: PurchaseInput) {
  const parsed = purchaseInputSchema.safeParse(raw);
  if (!parsed.success) throw new StockError(parsed.error.issues[0]?.message ?? "Dados inválidos");
  return parsed.data;
}

/** Cria o pedido de compra (status aberto). */
export async function createPurchase(session: SessionPayload, raw: PurchaseInput) {
  const input = parseInput(raw);
  return db.transaction((tx) => insertPurchase(tx, session, input));
}

async function insertPurchase(
  tx: Tx,
  session: SessionPayload,
  input: ReturnType<typeof parseInput>,
  extra: { invoiceNumber?: string | null; nfeKey?: string | null; invoiceTotals?: number[] } = {},
) {
  const companyId = session.companyId;
  {
    // Serializa a numeração das compras da empresa.
    await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${"purchases:" + companyId}))`);
    const supplierId = await validSupplier(tx, companyId, input.supplierId);
    const { lines, totals } = await buildLines(tx, companyId, input, extra.invoiceTotals);
    const [{ next }] = await tx
      .select({ next: sql<number>`coalesce(max(${pu.number}), 0)::int + 1` })
      .from(pu)
      .where(eq(pu.companyId, companyId));
    const [row] = await tx
      .insert(pu)
      .values({
        companyId,
        number: next,
        supplierId,
        orderDate: input.orderDate,
        expectedDate: input.expectedDate,
        freightCents: input.freight,
        discountCents: input.discount,
        subtotalCents: totals.subtotalCents,
        totalCents: totals.totalCents,
        notes: input.notes,
        invoiceNumber: extra.invoiceNumber ?? null,
        nfeKey: extra.nfeKey ?? null,
        createdBy: session.userId,
      })
      .returning({ id: pu.id, number: pu.number });
    await tx.insert(pi).values(lines.map((l) => ({ ...l, companyId, purchaseId: row.id })));
    return row;
  }
}

/* ------------------------- importação do XML da NF-e ------------------------ */

export type NfeImportLine = {
  /** Produto já cadastrado, ou "novo" para cadastrar a partir da nota. */
  productId: string | "novo";
  quantity: string;
  unitCostCents: number;
  totalCents: number;
  newProduct?: { name: string; unit: string; ncm: string | null; barcode: string | null; sellable: boolean; priceCents: number };
};

export type NfeImportInput = {
  key: string;
  number: string;
  series: string;
  issueDate: string;
  supplier: { document: string; name: string; tradeName: string | null; phone: string | null; email: string | null };
  freightCents: number;
  discountCents: number;
  lines: NfeImportLine[];
};

/** Compra já importada com esta chave, se houver. */
export async function purchaseByNfeKey(companyId: string, key: string) {
  const [row] = await db
    .select({ id: pu.id, number: pu.number })
    .from(pu)
    .where(and(eq(pu.companyId, companyId), eq(pu.nfeKey, key)));
  return row ?? null;
}

/**
 * Cria a compra (aberta) a partir da nota do fornecedor: acha ou cadastra o fornecedor pelo CNPJ,
 * cadastra os produtos novos e lança os itens. A entrada no estoque continua no botão "Receber".
 */
export async function importNfePurchase(session: SessionPayload, input: NfeImportInput) {
  const companyId = session.companyId;
  if (!/^\d{44}$/.test(input.key)) throw new StockError("Chave da nota inválida.");
  if (!input.lines.length) throw new StockError("A nota não tem itens.");
  return db.transaction(async (tx) => {
    await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${"nfe:" + companyId + ":" + input.key}))`);
    const [dup] = await tx
      .select({ number: pu.number })
      .from(pu)
      .where(and(eq(pu.companyId, companyId), eq(pu.nfeKey, input.key)));
    if (dup) throw new StockError(`Esta nota já foi importada na compra nº ${dup.number}.`);

    const s = schema.suppliers;
    const [found] = await tx
      .select({ id: s.id })
      .from(s)
      .where(and(eq(s.companyId, companyId), eq(s.document, input.supplier.document)));
    let supplierId = found?.id;
    if (!supplierId) {
      const [created] = await tx
        .insert(s)
        .values({
          companyId,
          name: input.supplier.tradeName || input.supplier.name,
          document: input.supplier.document,
          phone: input.supplier.phone,
          email: input.supplier.email,
          notes: input.supplier.tradeName ? `Razão social: ${input.supplier.name}` : null,
        })
        .returning({ id: s.id });
      supplierId = created.id;
    }

    const items: { productId: string; quantity: string; unitCost: number }[] = [];
    // Reutilizar o cadastro dentro desta nota, mantendo os lotes em linhas separadas.
    const createdByEan = new Map<string, { id: string; product: NonNullable<NfeImportLine["newProduct"]> }>();
    for (const line of input.lines) {
      let productId = line.productId;
      if (productId === "novo") {
        const np = line.newProduct;
        if (!np || np.name.trim().length < 2) throw new StockError("Informe o nome do produto novo.");
        if (np.sellable && np.priceCents <= 0) throw new StockError(`Informe o preço de venda de "${np.name}".`);
        const prior = np.barcode ? createdByEan.get(np.barcode) : undefined;
        if (prior) {
          const other = prior.product;
          if (np.name !== other.name || np.unit !== other.unit || np.sellable !== other.sellable ||
              np.priceCents !== other.priceCents || np.ncm !== other.ncm) {
            throw new StockError("O mesmo código de barras tem cadastros diferentes. Confira os itens antes de importar.");
          }
          items.push({ productId: prior.id, quantity: line.quantity, unitCost: line.unitCostCents });
          continue;
        }
        const [created] = await tx
          .insert(schema.products)
          .values({
            companyId,
            name: np.name.trim().slice(0, 120),
            unit: np.unit,
            ncm: np.ncm && /^\d{8}$/.test(np.ncm) ? np.ncm : null,
            barcode: np.barcode,
            sellable: np.sellable,
            priceCents: np.sellable ? np.priceCents : 0,
            costCents: line.unitCostCents,
          })
          .returning({ id: schema.products.id });
        if (np.barcode) createdByEan.set(np.barcode, { id: created.id, product: np });
        productId = created.id;
      }
      items.push({ productId, quantity: line.quantity, unitCost: line.unitCostCents });
    }

    const parsed = parseInput({
      supplierId,
      orderDate: input.issueDate,
      expectedDate: null,
      freight: input.freightCents,
      discount: input.discountCents,
      notes: `Importada do XML da NF-e ${input.number}${input.series ? ` série ${input.series}` : ""}. Chave ${input.key}.`,
      items,
    });
    return insertPurchase(tx, session, parsed, { invoiceNumber: input.number || null, nfeKey: input.key, invoiceTotals: input.lines.map((l) => l.totalCents) });
  });
}

/** Edita um pedido ainda aberto (troca todos os itens). */
export async function updatePurchase(session: SessionPayload, id: string, raw: PurchaseInput) {
  const input = parseInput(raw);
  const companyId = session.companyId;
  await db.transaction(async (tx) => {
    const [cur] = await tx
      .select({ status: pu.status, receivedDate: pu.receivedDate })
      .from(pu)
      .where(and(eq(pu.companyId, companyId), eq(pu.id, id)))
      .for("update");
    if (!cur) throw new StockError("Compra não encontrada.");
    if (cur.status !== "aberto" || cur.receivedDate) throw new StockError("Só dá para editar pedidos que ainda não foram recebidos.");
    const supplierId = await validSupplier(tx, companyId, input.supplierId);
    // Editar a data ou as observações não deve recalcular linhas originais da NF-e.
    const previous = await tx.select().from(pi).where(and(eq(pi.companyId, companyId), eq(pi.purchaseId, id)));
    const byId = new Map(previous.map((item) => [item.id, item]));
    const originalTotals = input.items.map((item) => {
      if (!item.originalId) return undefined;
      const old = byId.get(item.originalId);
      if (!old) throw new StockError("Pedido alterado. Recarregue antes de salvar.");
      byId.delete(item.originalId);
      return old.productId === item.productId && old.quantity === item.quantity && old.unitCostCents === item.unitCost
        ? old.totalCents : undefined;
    });
    const { lines, totals } = await buildLines(tx, companyId, input, originalTotals);
    await tx
      .update(pu)
      .set({
        supplierId,
        orderDate: input.orderDate,
        expectedDate: input.expectedDate,
        freightCents: input.freight,
        discountCents: input.discount,
        subtotalCents: totals.subtotalCents,
        totalCents: totals.totalCents,
        notes: input.notes,
      })
      .where(and(eq(pu.companyId, companyId), eq(pu.id, id)));
    await tx.delete(pi).where(and(eq(pi.purchaseId, id), eq(pi.companyId, companyId)));
    await tx.insert(pi).values(lines.map((l) => ({ ...l, companyId, purchaseId: id })));
  });
}

/**
 * Entrada da mercadoria: soma no estoque com o custo (frete e desconto rateados),
 * recalcula o custo médio e, com o financeiro ligado, gera as contas a pagar.
 */
export async function receivePurchase(
  session: SessionPayload,
  id: string,
  raw: Record<string, string>,
  opts: { createPayables: boolean },
) {
  const parsed = receiveSchema.safeParse(raw);
  if (!parsed.success) throw new StockError(parsed.error.issues[0]?.message ?? "Dados inválidos");
  const r = parsed.data;
  const companyId = session.companyId;

  return db.transaction(async (tx) => {
    const [purchase] = await tx
      .select()
      .from(pu)
      .where(and(eq(pu.companyId, companyId), eq(pu.id, id)))
      .for("update");
    if (!purchase) throw new StockError("Compra não encontrada.");
    if (purchase.status !== "aberto") throw new StockError("Esta compra já foi recebida ou cancelada.");
    const items = await tx.select().from(pi).where(and(eq(pi.purchaseId, id), eq(pi.companyId, companyId))).orderBy(asc(pi.position));
    if (!items.length) throw new StockError("A compra não tem itens.");

    // O bloqueio acima serializa entregas. Um segundo envio da mesma tela fica obsoleto.
    if (raw.revision !== String(purchase.receipts.length)) {
      throw new StockError("Outra entrega foi registrada. Atualize a página e confira o saldo.");
    }
    if (raw.closeBalance === "1") {
      if (!purchase.receipts.length) throw new StockError("Sem entregas. Cancele o pedido em vez de encerrar o saldo.");
      await tx.update(pu).set({ status: "recebido", balanceClosed: true })
        .where(and(eq(pu.companyId, companyId), eq(pu.id, id)));
      return { payables: 0 };
    }

    const quantities = Object.fromEntries(items.map((item) => [item.id, raw["qty-" + item.id]]));
    const receipt = calculateReceipt(items, purchase.freightCents, purchase.discountCents, quantities);
    if ("error" in receipt) throw new StockError(receipt.error);
    const { amountCents, lines, complete } = receipt;
    if (opts.createPayables && r.payment === "prazo" && amountCents > 0 && r.installments > amountCents) {
      throw new StockError("Reduza o número de parcelas. Cada parcela deve ter ao menos um centavo.");
    }
    const unitCosts = landedUnitCosts(items, purchase.freightCents, purchase.discountCents);
    const byItem = new Map(lines.map((line) => [line.itemId, line]));
    // Trava os produtos sempre na mesma ordem (id), como vendas e produção, para não haver deadlock.
    await lockProducts(tx, companyId, items.filter((item) => byItem.has(item.id)).map((item) => item.productId));
    for (const [i, item] of items.entries()) {
      const line = byItem.get(item.id);
      if (!line) continue;
      if (!item.productId) throw new StockError("Produto excluído. Não é possível dar entrada neste item.");
      await applyStockMove(tx, {
        companyId,
        productId: item.productId,
        quantity: line.quantity,
        reason: "compra",
        purchaseId: id,
        userId: session.userId,
        entryCostCents: unitCosts[i],
        notes: r.invoiceNumber ? `NF ${r.invoiceNumber}` : null,
      });
      await tx.update(pi).set({ receivedQty: line.cumulative })
        .where(and(eq(pi.companyId, companyId), eq(pi.id, item.id)));
    }

    await tx.update(pu).set({
      status: complete ? "recebido" : "aberto",
      receivedDate: r.receivedDate,
      receivedBy: session.userId,
      invoiceNumber: r.invoiceNumber,
      receipts: [...purchase.receipts, {
        date: r.receivedDate, userId: session.userId, invoice: r.invoiceNumber, amountCents,
        lines: lines.map(({ itemId, quantity }) => ({ itemId, quantity })),
      }],
    }).where(and(eq(pu.companyId, companyId), eq(pu.id, id)));

    let payables = 0;
    if (opts.createPayables && r.payment !== "nada" && amountCents > 0) {
      let supplierName: string | null = null;
      if (purchase.supplierId) {
        const [s] = await tx.select({ name: schema.suppliers.name }).from(schema.suppliers).where(and(eq(schema.suppliers.id, purchase.supplierId), eq(schema.suppliers.companyId, companyId)));
        supplierName = s?.name ?? null;
      }
      const category = await purchaseCategory(tx, companyId);
      const parts =
        r.payment === "avista"
          ? [{ installment: 1, dueDate: r.receivedDate, amountCents }]
          : buildPayables(amountCents, r.firstDueDate!, r.installments, r.intervalDays);
      const groupId = parts.length > 1 ? randomUUID() : null;
      const paidToday = r.payment === "avista";
      await tx.insert(schema.financeEntries).values(
        parts.map((part) => ({
          companyId,
          type: "pagar" as const,
          description: `Compra nº ${purchase.number}${r.invoiceNumber ? ` (NF ${r.invoiceNumber})` : ""}`,
          category,
          counterparty: supplierName,
          amountCents: part.amountCents,
          dueDate: part.dueDate,
          paidDate: paidToday ? r.receivedDate : null,
          paidAmountCents: paidToday ? part.amountCents : null,
          paymentMethod: paidToday ? r.paymentMethod : null,
          groupId,
          installment: part.installment,
          installments: parts.length,
          purchaseId: id,
          createdBy: session.userId,
        })),
      );
      payables = parts.length;
    }
    return { payables };
  });
}

/**
 * Cancela um pedido aberto, ou estorna uma compra recebida: tira do estoque o que entrou
 * e apaga as contas a pagar que ainda não foram pagas. Com parcela já paga, não deixa
 * (é preciso estornar o pagamento no financeiro antes).
 */
export async function cancelPurchase(session: SessionPayload, id: string, reason: string) {
  const companyId = session.companyId;
  await db.transaction(async (tx) => {
    const [purchase] = await tx
      .select({ status: pu.status, receivedDate: pu.receivedDate, number: pu.number })
      .from(pu)
      .where(and(eq(pu.companyId, companyId), eq(pu.id, id)))
      .for("update");
    if (!purchase) throw new StockError("Compra não encontrada.");
    if (purchase.status === "cancelado") throw new StockError("Esta compra já foi cancelada.");

    if (purchase.receivedDate) {
      const fe = schema.financeEntries;
      const entries = await tx
        .select({ paidDate: fe.paidDate })
        .from(fe)
        .where(and(eq(fe.companyId, companyId), eq(fe.purchaseId, id)))
        .for("update");
      if (entries.some((entry) => entry.paidDate))
        throw new StockError("Esta compra tem parcela paga no financeiro. Estorne o pagamento lá antes de cancelar a compra.");
      await tx.delete(fe).where(and(eq(fe.companyId, companyId), eq(fe.purchaseId, id)));

      const items = await tx.select().from(pi).where(and(eq(pi.purchaseId, id), eq(pi.companyId, companyId)));
      await lockProducts(tx, companyId, items.filter((item) => Number(item.receivedQty) !== 0).map((item) => item.productId));
      for (const item of items) {
        if (Number(item.receivedQty) === 0) continue;
        if (!item.productId) throw new StockError("Produto excluído. Confira o estoque antes do estorno.");
        const [exists] = await tx
          .select({ id: schema.products.id })
          .from(schema.products)
          .where(and(eq(schema.products.companyId, companyId), eq(schema.products.id, item.productId)));
        if (!exists) throw new StockError("Produto não encontrado para estorno.");
        await applyStockMove(tx, {
          companyId,
          productId: item.productId,
          quantity: (-Number(item.receivedQty)).toFixed(3),
          reason: "cancelamento_compra",
          purchaseId: id,
          userId: session.userId,
          notes: reason,
        });
      }
    }
    await tx.update(pu).set({ status: "cancelado", canceledAt: new Date(), cancelReason: reason }).where(and(eq(pu.companyId, companyId), eq(pu.id, id)));
  });
}

/* ------------------------------- consultas ------------------------------ */

export type PurchaseFilter = { status?: PurchaseStatus; supplierId?: string; q?: string };

function purchasesWhere(companyId: string, f: PurchaseFilter) {
  const conds: SQL[] = [eq(pu.companyId, companyId)];
  if (f.status) conds.push(eq(pu.status, f.status));
  if (f.supplierId) conds.push(eq(pu.supplierId, f.supplierId));
  const term = f.q?.trim();
  if (term) {
    const like = `%${term}%`;
    conds.push(
      sql`(${schema.suppliers.name} ilike ${like} or ${pu.invoiceNumber} ilike ${like} or ${pu.number}::text = ${term} or exists (select 1 from purchase_items x where x.company_id = ${companyId} and x.purchase_id = ${pu.id} and x.description ilike ${like}))`,
    );
  }
  return and(...conds);
}

const purchaseSupplier = (companyId: string) => and(eq(schema.suppliers.id, pu.supplierId), eq(schema.suppliers.companyId, companyId));

export async function countPurchases(companyId: string, f: PurchaseFilter = {}) {
  const [row] = await db
    .select({ n: sql<number>`count(*)::int` })
    .from(pu)
    .leftJoin(schema.suppliers, purchaseSupplier(companyId))
    .where(purchasesWhere(companyId, f));
  return row.n;
}

export async function listPurchases(companyId: string, f: PurchaseFilter, page: Page) {
  const query = db
    .select({
      id: pu.id,
      number: pu.number,
      status: pu.status,
      orderDate: pu.orderDate,
      expectedDate: pu.expectedDate,
      receivedDate: pu.receivedDate,
      balanceClosed: pu.balanceClosed,
      totalCents: pu.totalCents,
      invoiceNumber: pu.invoiceNumber,
      supplierName: schema.suppliers.name,
      itemCount: sql<number>`(select count(*)::int from purchase_items x where x.company_id = ${companyId} and x.purchase_id = ${pu.id})`,
    })
    .from(pu)
    .leftJoin(schema.suppliers, purchaseSupplier(companyId))
    .where(purchasesWhere(companyId, f))
    .orderBy(desc(pu.number))
    .$dynamic();
  return fromPage(query, page);
}

export async function getPurchase(companyId: string, id: string) {
  const [row] = await db
    .select({ purchase: pu, supplierName: schema.suppliers.name, supplierPhone: schema.suppliers.phone })
    .from(pu)
    .leftJoin(schema.suppliers, and(eq(schema.suppliers.id, pu.supplierId), eq(schema.suppliers.companyId, companyId)))
    .where(and(eq(pu.companyId, companyId), eq(pu.id, id)))
    .limit(1);
  if (!row) return null;
  const fe = schema.financeEntries;
  const [items, payables] = await Promise.all([
    db.select().from(pi).where(and(eq(pi.purchaseId, id), eq(pi.companyId, companyId))).orderBy(asc(pi.position)),
    db
      .select()
      .from(fe)
      .where(and(eq(fe.companyId, companyId), eq(fe.purchaseId, id)))
      .orderBy(asc(fe.installment)),
  ]);
  return { ...row, items, payables };
}

/** Último custo pago por produto (para sugerir no pedido). */
export async function lastCosts(companyId: string) {
  const rows = await db.execute<{ product_id: string; unit_cost_cents: number }>(sql`
    select distinct on (x.product_id) x.product_id, x.unit_cost_cents
    from purchase_items x join purchases c on c.id = x.purchase_id
    where c.company_id = ${companyId} and x.company_id = c.company_id and c.status <> 'cancelado' and x.received_qty > 0 and x.product_id is not null
    order by x.product_id, c.received_date desc, c.number desc, x.position desc`);
  return new Map(rows.rows.map((r) => [r.product_id, Number(r.unit_cost_cents)]));
}
