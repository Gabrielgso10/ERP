/**
 * Empresa completa e fictícia para a matriz de permissões: um registro de cada tipo, para que toda ação
 * tenha algo real em que mexer. Cada nome carrega a `marca` da empresa, para detectar vazamento.
 */
import { randomUUID } from "node:crypto";
import { sql } from "drizzle-orm";
import { db, schema } from "@/db";
import { MODULE_KEYS } from "@/lib/segments";
import type { Permission } from "@/lib/permissions";

export type Seeded = Awaited<ReturnType<typeof seedCompany>>;

const today = () => new Date().toISOString().slice(0, 10);

export async function seedCompany(tag: string) {
  const marca = `${tag}-${randomUUID().slice(0, 8)}`;
  const companyId = randomUUID();
  await db.insert(schema.companies).values({
    id: companyId,
    name: `Empresa ${marca}`,
    segment: "salao",
    modules: [...MODULE_KEYS],
    onboardedAt: new Date(),
  });
  const user = async (role: "owner" | "staff", name: string, permissions: Permission[] | null = null) =>
    (
      await db
        .insert(schema.users)
        .values({ companyId, name: `${name} ${marca}`, email: `${name.toLowerCase()}-${randomUUID()}@exemplo.test`, passwordHash: "x", role, permissions })
        .returning()
    )[0];
  const owner = await user("owner", "Dona");
  // Quem age nos testes: o papel e os acessos mudam a cada caso.
  const actor = await user("staff", "Ator", []);
  const colleague = await user("staff", "Colega", ["vender"]);

  const [fn] = await db.insert(schema.jobFunctions).values({ companyId, name: `Função ${marca}`, permissions: ["vender"] }).returning();
  const [customer] = await db.insert(schema.customers).values({ companyId, name: `Cliente ${marca}`, phone: "11999990000" }).returning();
  const [supplier] = await db.insert(schema.suppliers).values({ companyId, name: `Fornecedor ${marca}` }).returning();
  const [product] = await db
    .insert(schema.products)
    .values({ companyId, name: `Produto ${marca}`, sku: `P-${marca}`, priceCents: 500, costCents: 200, stockQty: "10", sellable: true, active: true, recipeYield: "1" })
    .returning();
  const [ingredient] = await db
    .insert(schema.products)
    .values({ companyId, name: `Insumo ${marca}`, sku: `I-${marca}`, unit: "KG", priceCents: 0, costCents: 100, stockQty: "50", sellable: false, active: true })
    .returning();
  await db.insert(schema.recipeItems).values({ companyId, productId: product.id, ingredientId: ingredient.id, quantity: "0.100" });
  const [service] = await db.insert(schema.services).values({ companyId, name: `Serviço ${marca}`, priceCents: 3000, durationMin: 30 }).returning();
  const [category] = await db.insert(schema.categories).values({ companyId, kind: "produto", name: `Categoria ${marca}` }).returning();

  const [professional] = await db.insert(schema.professionals).values({ companyId, name: `Profissional ${marca}` }).returning();
  for (let weekday = 0; weekday < 7; weekday++) {
    await db.insert(schema.professionalHours).values({ companyId, professionalId: professional.id, weekday, startMin: 0, endMin: 24 * 60 - 1 });
  }
  // Longe das datas que os testes usam para agendar.
  const blockDay = new Date(Date.now() + 200 * 86400_000).toISOString().slice(0, 10);
  const [block] = await db
    .insert(schema.scheduleBlocks)
    .values({ companyId, professionalId: professional.id, kind: "outro", description: `Folga ${marca}`, startDate: blockDay, endDate: blockDay })
    .returning();
  const start = new Date(Date.now() + 3 * 86400_000);
  start.setUTCHours(13, 0, 0, 0);
  const [appointment] = await db
    .insert(schema.appointments)
    .values({ companyId, professionalId: professional.id, customerName: `Cliente ${marca}`, customerId: customer.id, startsAt: start, endsAt: new Date(start.getTime() + 30 * 60_000) })
    .returning();
  await db
    .insert(schema.appointmentServices)
    .values({ companyId, appointmentId: appointment.id, serviceId: service.id, description: service.name, durationMin: 30, priceCents: 3000 });

  const [cash] = await db.insert(schema.cashRegisters).values({ companyId, openedBy: actor.id, openingCents: 10000 }).returning();
  const [movement] = await db
    .insert(schema.cashMovements)
    .values({ companyId, cashRegisterId: cash.id, type: "sangria", amountCents: 100, userId: actor.id, notes: `Sangria ${marca}` })
    .returning();

  const sale = async (number: number, userId: string) => {
    const [s] = await db
      .insert(schema.sales)
      .values({ companyId, number, userId, cashRegisterId: cash.id, customerId: customer.id, subtotalCents: 1000, totalCents: 1000, notes: `Venda ${marca}`, requestId: randomUUID() })
      .returning();
    await db.insert(schema.saleItems).values({ companyId, saleId: s.id, kind: "product", productId: product.id, description: product.name, quantity: "2", unitPriceCents: 500, totalCents: 1000 });
    await db.insert(schema.salePayments).values({ companyId, saleId: s.id, method: "dinheiro", amountCents: 1000 });
    return s;
  };
  const mySale = await sale(1, actor.id);
  const otherSale = await sale(2, colleague.id);
  const thirdSale = await sale(3, actor.id);
  const fourthSale = await sale(4, actor.id);
  const doc = async (saleId: string, number: number, values: Partial<typeof schema.fiscalDocuments.$inferInsert>) =>
    (
      await db
        .insert(schema.fiscalDocuments)
        .values({ companyId, saleId, kind: "nfce", environment: "simulacao", status: "simulado", series: "1", number, totalCents: 1000, ...values })
        .returning()
    )[0];
  const simulatedDoc = await doc(mySale.id, 1, { payload: { emitente: `Razão ${marca}`, venda: "própria" } });
  const colleagueDoc = await doc(otherSale.id, 4, { payload: { emitente: `Razão ${marca}`, venda: "colega" } });
  const contingencyDoc = await doc(fourthSale.id, 2, { status: "contingencia" });
  const uncertainDoc = await doc(thirdSale.id, 3, {
    status: "processando",
    environment: "homologacao",
    needsCheck: true,
    accessKey: "3".repeat(44),
    createdAt: new Date(Date.now() - 2 * 86400_000),
  });

  await db.insert(schema.fiscalSettings).values({ companyId, environment: "simulacao", nfceEnabled: true, nfseEnabled: false, legalName: `Razão ${marca}` });

  const [entry] = await db
    .insert(schema.financeEntries)
    .values({ companyId, type: "pagar", description: `Conta ${marca}`, amountCents: 5000, dueDate: today(), createdBy: owner.id })
    .returning();
  const [installment] = await db
    .insert(schema.financeEntries)
    .values({ companyId, type: "receber", description: `Crediário ${marca}`, customerId: customer.id, saleId: thirdSale.id, amountCents: 1000, dueDate: today(), createdBy: actor.id })
    .returning();
  const [purchase] = await db.insert(schema.purchases).values({ companyId, number: 1, orderDate: today(), supplierId: supplier.id }).returning();
  const [purchaseItem] = await db
    .insert(schema.purchaseItems)
    .values({ companyId, purchaseId: purchase.id, productId: ingredient.id, description: ingredient.name, quantity: "5", unitCostCents: 100, totalCents: 500 })
    .returning();
  const [production] = await db
    .insert(schema.productions)
    .values({ companyId, number: 1, productId: product.id, batches: "1", quantity: "1", totalCostCents: 10, unitCostCents: 10, userId: actor.id })
    .returning();

  return {
    marca,
    companyId,
    owner,
    actor,
    colleague,
    fn,
    customer,
    supplier,
    product,
    ingredient,
    service,
    category,
    professional,
    block,
    appointment,
    cash,
    movement,
    mySale,
    otherSale,
    thirdSale,
    fourthSale,
    simulatedDoc,
    contingencyDoc,
    uncertainDoc,
    entry,
    installment,
    purchase,
    purchaseItem,
    production,
    colleagueDoc,
  };
}

/** Tudo o que a empresa tem no banco, em ordem estável: o que a ação mudou aparece na comparação. */
export async function snapshot(companyId: string): Promise<string> {
  const tables = await db.execute<{ table_name: string }>(
    sql`select table_name from information_schema.columns where table_schema = 'public' and column_name = 'company_id' order by table_name`,
  );
  const out: Record<string, unknown> = {};
  out.companies = (await db.execute(sql`select * from companies where id = ${companyId}`)).rows;
  for (const { table_name } of tables.rows) {
    const rows = await db.execute(sql`select * from ${sql.identifier(table_name)} where company_id = ${companyId}`);
    out[table_name] = rows.rows.map((r) => JSON.stringify(r)).sort();
  }
  return JSON.stringify(out);
}

export async function dropCompany(companyId: string) {
  await db.delete(schema.companies).where(sql`${schema.companies.id} = ${companyId}`);
}
