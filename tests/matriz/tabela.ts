/**
 * Matriz de permissões: o que cada ação do servidor, página e rota exige, declarado num lugar só.
 *
 * Regras:
 * - { exige: [...] } — todos os grupos são obrigatórios; um grupo em lista ([a, b]) aceita qualquer um deles.
 * - { owner: true } — só o administrador.
 * - { sessao: true } — qualquer pessoa com sessão pronta (sem senha provisória pendente).
 * - { conta: true } — qualquer pessoa conectada, mesmo com a senha provisória (criar a própria senha).
 * - { publico: "motivo" } — sem sessão, com a justificativa.
 *
 * `chamar` recebe a empresa dona dos registros: a própria (recusa e controle positivo) ou a outra
 * (isolamento entre empresas). `muda` diz se a ação grava algo; `escopo` se recebe registro por id.
 */
import { readFileSync } from "node:fs";
import path from "node:path";
import type { Permission } from "@/lib/permissions";
import { todayISO } from "@/lib/format";
import { readZip, sheetRows } from "../support/zip";
import type { Seeded } from "./seed";

export type Grupo = Permission | readonly Permission[];
export type Regra = { publico: string } | { conta: true } | { sessao: true } | { owner: true } | { exige: readonly Grupo[] };

type Mod = Record<string, (...args: never[]) => unknown>;
export type Acao = {
  regra: Regra;
  muda: boolean;
  escopo?: boolean;
  /** Prepara a empresa antes da chamada (ex.: senha conhecida). */
  preparar?: (a: Seeded, ator: string) => Promise<void>;
  chamar: (m: Mod, a: Seeded) => unknown;
  /** Acessos a mais no controle positivo (ex.: quem cadastra a equipe só concede o que tem). */
  positivo?: Permission[];
  /** Redirecionamento que significa sucesso e coincide com o de recusa (ex.: sair de todos os aparelhos). */
  okRedirect?: string;
  /**
   * Recusa sem mensagem, documentada: a ação ignora o pedido e volta para a lista (redirecionamento esperado)
   * ou não devolve nada ("vazio"). Sem isto, a recusa precisa ser explícita: guarda ou mensagem de acesso.
   */
  recusaSilenciosa?: string | "vazio" | ((a: Seeded) => string);
  /** O sucesso não devolve nada (a tela recarrega). Sem isto, o sucesso precisa de redirect, ok:true ou dado. */
  sucessoVazio?: true;
  /** Com ids de outra empresa a ação ignora o pedido sem mensagem (mesmos formatos de recusaSilenciosa). */
  idorSilencioso?: string | "vazio" | ((a: Seeded) => string);
  /** Com id de outra empresa a ação grava na própria empresa sem o vínculo (ex.: conta sem cliente). */
  idorGravaSemVinculo?: true;
  /** Leitura com id de outra empresa: contrato da resposta vazia legítima. */
  idorVazio?: (r: unknown) => boolean;
  /** Para ações que só leem: o resultado tem dado da empresa `a`? */
  revela?: (r: unknown, a: Seeded) => boolean;
};

export const SENHA = "Matriz!2026-teste";

export function fd(obj: Record<string, string | string[] | File | undefined>): FormData {
  const f = new FormData();
  for (const [k, v] of Object.entries(obj)) {
    if (v === undefined) continue;
    if (Array.isArray(v)) for (const x of v) f.append(k, x);
    else f.set(k, v);
  }
  return f;
}

const today = () => new Date().toISOString().slice(0, 10);
const inDays = (n: number) => new Date(Date.now() + n * 86400_000).toISOString().slice(0, 10);
const json = (v: unknown) => JSON.stringify(v);
const has = (r: unknown, a: Seeded) => JSON.stringify(r ?? null).includes(a.marca);

const NFE_XML = readFileSync(path.resolve(__dirname, "../fixtures/nfe-fornecedor.xml"), "utf8");
const xmlFile = () => new File([NFE_XML], "nota.xml", { type: "text/xml" });
// PNG de 1×1 pixel.
export const PNG = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==", "base64");

const A = "src/app/(app)";
const AUTH = "src/app/(auth)/actions.ts";

/** Chave: `arquivo#export`, como o inventário gera. */
export const ACOES: Record<string, Acao> = {
  // ---------------- Agenda e profissionais ----------------
  [`${A}/agenda/actions.ts#saveAppointmentAction`]: {
    regra: { exige: ["agenda"] },
    muda: true,
    escopo: true,
    chamar: (m, a) =>
      m.saveAppointmentAction(
        null as never,
        {} as never,
        fd({ professionalId: a.professional.id, date: inDays(4), time: "15:00", customerId: a.customer.id, customerName: "", serviceIds: [a.service.id] }) as never,
      ),
  },
  [`${A}/agenda/actions.ts#changeStatusAction`]: {
    regra: { exige: ["agenda"] },
    muda: true,
    escopo: true,
    chamar: (m, a) => m.changeStatusAction(a.appointment.id as never, "confirmado" as never),
  },
  [`${A}/agenda/actions.ts#freeSlotsAction`]: {
    idorVazio: (r) => JSON.stringify(r) === JSON.stringify({ slots: [], worksThatDay: false, blocks: [] }),
    regra: { exige: ["agenda"] },
    muda: false,
    escopo: true,
    chamar: (m, a) => m.freeSlotsAction({ professionalId: a.professional.id, date: inDays(3), durationMin: 30 } as never),
    // O profissional trabalha o dia todo: só quem alcança o expediente dele recebe horários.
    revela: (r) => ((r as { slots?: number[] })?.slots?.length ?? 0) > 0,
  },
  [`${A}/agenda/folgas/actions.ts#saveScheduleBlockAction`]: {
    regra: { exige: ["agenda"] },
    muda: true,
    escopo: true,
    chamar: (m, a) =>
      m.saveScheduleBlockAction(
        a.block.id as never,
        {} as never,
        fd({ professionalId: a.professional.id, kind: "ferias", startDate: inDays(210), endDate: inDays(220) }) as never,
      ),
  },
  [`${A}/agenda/folgas/actions.ts#deleteScheduleBlockAction`]: {
    idorSilencioso: "/agenda/folgas",
    regra: { exige: ["agenda"] },
    muda: true,
    escopo: true,
    chamar: (m, a) => m.deleteScheduleBlockAction(a.block.id as never),
  },
  [`${A}/profissionais/actions.ts#saveProfessionalAction`]: {
    regra: { exige: ["agenda"] },
    muda: true,
    escopo: true,
    chamar: (m, a) => m.saveProfessionalAction(a.professional.id as never, {} as never, fd({ name: "Profissional alterado", active: "on", commission: "10", productCommission: "0" }) as never),
  },
  [`${A}/profissionais/actions.ts#deleteProfessionalAction`]: {
    idorSilencioso: "/profissionais",
    regra: { exige: ["agenda"] },
    muda: true,
    escopo: true,
    chamar: (m, a) => m.deleteProfessionalAction(a.professional.id as never),
  },

  // ---------------- Caixa ----------------
  [`${A}/caixa/actions.ts#openCash`]: {
    regra: { exige: ["caixa"] },
    muda: true,
    preparar: async (a) => {
      const { db, schema } = await import("@/db");
      const { eq } = await import("drizzle-orm");
      await db.update(schema.cashRegisters).set({ status: "closed", closedAt: new Date() }).where(eq(schema.cashRegisters.id, a.cash.id));
    },
    chamar: (m) => m.openCash({} as never, fd({ opening: "50,00" }) as never),
  },
  [`${A}/caixa/actions.ts#addCashMovement`]: {
    regra: { exige: ["caixa"] },
    muda: true,
    chamar: (m) => m.addCashMovement({} as never, fd({ type: "suprimento", amount: "10,00", notes: "troco" }) as never),
  },
  [`${A}/caixa/actions.ts#undoCashMovement`]: {
    regra: { exige: ["caixa"] },
    muda: true,
    escopo: true,
    chamar: (m, a) => m.undoCashMovement({} as never, fd({ id: a.movement.id }) as never),
  },
  [`${A}/caixa/actions.ts#closeCash`]: {
    regra: { exige: ["caixa"] },
    muda: true,
    chamar: (m) => m.closeCash({} as never, fd({ counted: "100,00" }) as never),
  },

  // ---------------- Cadastros ----------------
  [`${A}/clientes/actions.ts#saveCustomer`]: {
    regra: { exige: ["clientes"] },
    muda: true,
    escopo: true,
    chamar: (m, a) => m.saveCustomer(a.customer.id as never, {} as never, fd({ name: "Cliente alterado" }) as never),
  },
  [`${A}/clientes/actions.ts#deleteCustomer`]: {
    recusaSilenciosa: "/clientes",
    idorSilencioso: "/clientes",
    regra: { exige: ["clientes", "excluir"] },
    muda: true,
    escopo: true,
    preparar: async (a) => {
      // Cliente sem histórico, para a exclusão não esbarrar em vínculo.
      const { db, schema } = await import("@/db");
      await db.insert(schema.customers).values({ id: CLIENTE_SOLTO(a), companyId: a.companyId, name: `Solto ${a.marca}` });
    },
    chamar: (m, a) => m.deleteCustomer(CLIENTE_SOLTO(a) as never),
  },
  [`${A}/produtos/actions.ts#saveProduct`]: {
    regra: { exige: ["produtos"] },
    muda: true,
    escopo: true,
    chamar: (m, a) =>
      m.saveProduct(a.product.id as never, {} as never, fd({ name: "Produto alterado", unit: "UN", price: "9,90", cost: "2,00", stockQty: "0", minStock: "0", sellable: "on", active: "on" }) as never),
  },
  [`${A}/produtos/actions.ts#deleteProduct`]: {
    recusaSilenciosa: "/produtos",
    idorSilencioso: "/produtos",
    regra: { exige: ["produtos", "excluir"] },
    muda: true,
    escopo: true,
    preparar: async (a) => {
      const { db, schema } = await import("@/db");
      await db.insert(schema.products).values({ id: PRODUTO_SOLTO(a), companyId: a.companyId, name: `Solto ${a.marca}`, sku: `S-${a.marca}` });
    },
    chamar: (m, a) => m.deleteProduct(PRODUTO_SOLTO(a) as never),
  },
  [`${A}/servicos/actions.ts#saveService`]: {
    regra: { exige: ["servicos"] },
    muda: true,
    escopo: true,
    chamar: (m, a) => m.saveService(a.service.id as never, {} as never, fd({ name: "Serviço alterado", price: "40,00", durationMin: "45", active: "on" }) as never),
  },
  [`${A}/servicos/actions.ts#deleteService`]: {
    recusaSilenciosa: "/servicos",
    idorSilencioso: "/servicos",
    regra: { exige: ["servicos", "excluir"] },
    muda: true,
    escopo: true,
    preparar: async (a) => {
      const { db, schema } = await import("@/db");
      await db.insert(schema.services).values({ id: SERVICO_SOLTO(a), companyId: a.companyId, name: `Solto ${a.marca}`, priceCents: 100 });
    },
    chamar: (m, a) => m.deleteService(SERVICO_SOLTO(a) as never),
  },
  [`${A}/fornecedores/actions.ts#saveSupplier`]: {
    regra: { exige: ["compras"] },
    muda: true,
    escopo: true,
    chamar: (m, a) => m.saveSupplier(a.supplier.id as never, {} as never, fd({ name: "Fornecedor alterado" }) as never),
  },
  [`${A}/fornecedores/actions.ts#deleteSupplier`]: {
    recusaSilenciosa: "/fornecedores",
    idorSilencioso: "/fornecedores",
    regra: { exige: ["compras"] },
    muda: true,
    escopo: true,
    chamar: (m, a) => m.deleteSupplier(a.supplier.id as never),
  },

  // ---------------- Estoque, produção, ficha técnica ----------------
  [`${A}/estoque/actions.ts#adjustStockAction`]: {
    regra: { exige: ["estoque"] },
    muda: true,
    escopo: true,
    chamar: (m, a) => m.adjustStockAction(a.product.id as never, {} as never, fd({ reason: "perda", quantity: "1", notes: "quebrou" }) as never),
  },
  [`${A}/estoque/actions.ts#setIdleDays`]: {
    regra: { exige: ["estoque", "configuracoes"] },
    muda: true,
    chamar: (m) => m.setIdleDays({} as never, fd({ days: "120" }) as never),
  },
  [`${A}/estoque/actions.ts#inventoryAction`]: {
    regra: { exige: ["estoque"] },
    muda: true,
    escopo: true,
    chamar: (m, a) => m.inventoryAction({} as never, fd({ [`count_${a.product.id}`]: "7" }) as never),
  },
  [`${A}/producao/actions.ts#produceAction`]: {
    regra: { exige: ["producao"] },
    muda: true,
    escopo: true,
    chamar: (m, a) => m.produceAction({} as never, fd({ productId: a.product.id, batches: "1" }) as never),
  },
  [`${A}/producao/actions.ts#cancelProductionAction`]: {
    recusaSilenciosa: "vazio",
    idorSilencioso: (b) => `/producao/${b.production.id}`,
    regra: { exige: ["producao", "excluir"] },
    muda: true,
    escopo: true,
    chamar: (m, a) => m.cancelProductionAction(a.production.id as never),
  },
  [`${A}/produtos/[id]/receita/actions.ts#saveRecipeAction`]: {
    regra: { exige: ["ficha_tecnica"] },
    muda: true,
    escopo: true,
    chamar: (m, a) =>
      m.saveRecipeAction(a.product.id as never, {} as never, fd({ payload: json({ recipeYield: "2", items: [{ ingredientId: a.ingredient.id, quantity: "0,250" }] }) }) as never),
  },
  [`${A}/produtos/[id]/receita/actions.ts#deleteRecipeAction`]: {
    recusaSilenciosa: (a) => `/produtos/${a.product.id}`,
    idorSilencioso: (b) => `/produtos/${b.product.id}`,
    regra: { exige: ["ficha_tecnica"] },
    muda: true,
    escopo: true,
    chamar: (m, a) => m.deleteRecipeAction(a.product.id as never),
  },

  // ---------------- Compras ----------------
  [`${A}/compras/actions.ts#savePurchaseAction`]: {
    regra: { exige: ["compras"] },
    muda: true,
    escopo: true,
    chamar: (m, a) =>
      m.savePurchaseAction(
        null as never,
        {} as never,
        fd({ payload: json({ supplierId: a.supplier.id, orderDate: today(), freight: "0", discount: "0", items: [{ productId: a.ingredient.id, quantity: "2", unitCost: "1,50" }] }) }) as never,
      ),
  },
  [`${A}/compras/actions.ts#receivePurchaseAction`]: {
    regra: { exige: ["compras"] },
    muda: true,
    escopo: true,
    chamar: (m, a) => m.receivePurchaseAction(a.purchase.id as never, {} as never, fd({ receivedDate: today(), payment: "nada", revision: "0", ["qty-" + a.purchaseItem.id]: "5" }) as never),
  },
  [`${A}/compras/actions.ts#cancelPurchaseAction`]: {
    regra: { exige: ["compras"] },
    muda: true,
    escopo: true,
    chamar: (m, a) => m.cancelPurchaseAction(a.purchase.id as never, {} as never, fd({ reason: "pedido errado" }) as never),
  },
  [`${A}/compras/importar/actions.ts#readNfeAction`]: {
    regra: { exige: ["compras"] },
    muda: false,
    chamar: (m) => m.readNfeAction(fd({ xml: xmlFile() }) as never),
    revela: (r) => (r as { ok?: boolean })?.ok === true,
  },
  [`${A}/compras/importar/actions.ts#importNfeAction`]: {
    regra: { exige: ["compras"] },
    muda: true,
    escopo: true,
    chamar: (m, a) =>
      m.importNfeAction(
        {} as never,
        fd({
          payload: json({
            key: "35260112345678000195550010000012341000012345",
            number: "1234",
            series: "1",
            issueDate: today(),
            supplier: { document: "12345678000195", name: "Distribuidora Matriz", tradeName: null, phone: null, email: null },
            freightCents: 0,
            discountCents: 0,
            lines: [{ productId: a.ingredient.id, quantity: "3", totalCents: 900 }],
          }),
        }) as never,
      ),
  },

  // ---------------- Financeiro ----------------
  [`${A}/financeiro/actions.ts#saveEntry`]: {
    idorGravaSemVinculo: true,
    regra: { exige: ["financeiro"] },
    muda: true,
    escopo: true,
    chamar: (m, a) =>
      m.saveEntry(null as never, {} as never, fd({ type: "receber", description: "Conta nova", amount: "30,00", dueDate: inDays(5), customerId: a.customer.id }) as never),
  },
  [`${A}/financeiro/actions.ts#settleEntry`]: {
    regra: { exige: ["financeiro"] },
    muda: true,
    escopo: true,
    chamar: (m, a) => m.settleEntry(a.entry.id as never, {} as never, fd({ paidDate: today(), paidAmount: "50,00", paymentMethod: "pix" }) as never),
  },
  [`${A}/financeiro/actions.ts#reopenEntry`]: {
    recusaSilenciosa: "vazio",
    sucessoVazio: true,
    idorSilencioso: "vazio",
    regra: { exige: ["financeiro"] },
    muda: true,
    escopo: true,
    preparar: async (a) => {
      const { db, schema } = await import("@/db");
      const { eq } = await import("drizzle-orm");
      await db.update(schema.financeEntries).set({ paidDate: today(), paidAmountCents: 5000, paymentMethod: "pix" }).where(eq(schema.financeEntries.id, a.entry.id));
    },
    chamar: (m, a) => m.reopenEntry(a.entry.id as never),
  },
  [`${A}/financeiro/actions.ts#deleteEntry`]: {
    recusaSilenciosa: "/financeiro",
    idorSilencioso: "/financeiro?tipo=receber",
    regra: { exige: ["financeiro"] },
    muda: true,
    escopo: true,
    chamar: (m, a) => m.deleteEntry(a.entry.id as never),
  },

  // ---------------- Crediário ----------------
  [`${A}/crediario/actions.ts#receiveInstallmentAction`]: {
    regra: { exige: ["crediario"] },
    muda: true,
    escopo: true,
    chamar: (m, a) => m.receiveInstallmentAction(a.installment.id as never, 0 as never, {} as never, fd({ amount: "10,00", method: "dinheiro" }) as never),
  },
  [`${A}/crediario/actions.ts#undoReceiptAction`]: {
    regra: { exige: ["crediario"] },
    muda: true,
    escopo: true,
    preparar: async (a, ator) => {
      const { db, schema } = await import("@/db");
      const { eq } = await import("drizzle-orm");
      await db
        .update(schema.financeEntries)
        .set({ paidDate: today(), paidAmountCents: 1000, paymentMethod: "pix", cashRegisterId: a.cash.id, receivedBy: ator })
        .where(eq(schema.financeEntries.id, a.installment.id));
    },
    chamar: (m, a) => m.undoReceiptAction(a.installment.id as never, 0 as never),
  },
  [`${A}/pdv/actions.ts#customerCreditAction`]: {
    recusaSilenciosa: "vazio",
    regra: { exige: ["crediario"] },
    muda: false,
    escopo: true,
    chamar: (m, a) => m.customerCreditAction(a.customer.id as never),
    revela: (r) => ((r as { openCents?: number } | null)?.openCents ?? 0) > 0,
    idorVazio: (r) => JSON.stringify(r) === JSON.stringify({ openCents: 0, overdueCents: 0 }),
  },

  // ---------------- Vendas, PDV, notas ----------------
  [`${A}/pdv/actions.ts#resolveSaleRequestAction`]: {
    regra: { exige: ["vender"] },
    // Com a venda gravada não muda nada; chave desconhecida fica descartada só na própria empresa.
    muda: false,
    idorGravaSemVinculo: true,
    escopo: true,
    chamar: (m, a) => m.resolveSaleRequestAction(a.mySale.requestId as never),
    revela: (r, a) => (r as { state?: string; id?: string } | undefined)?.state === "registrada" && (r as { id: string }).id === a.mySale.id,
    idorVazio: (r) => ["descartada", "alheia"].includes((r as { state?: string } | undefined)?.state ?? ""),
  },
  [`${A}/pdv/actions.ts#finalizeSale`]: {
    regra: { exige: ["vender"] },
    muda: true,
    escopo: true,
    chamar: (m, a) =>
      m.finalizeSale({
        items: [{ kind: "product", id: a.product.id, quantity: "1", shownPriceCents: 500 }],
        customerId: a.customer.id,
        payments: [{ method: "pix", amountCents: 500 }],
      } as never),
  },
  [`${A}/vendas/actions.ts#cancelSaleAction`]: {
    regra: { exige: ["cancelar_vendas"] },
    muda: true,
    escopo: true,
    chamar: (m, a) => m.cancelSaleAction(a.mySale.id as never, {} as never, fd({ reason: "cliente desistiu" }) as never),
  },
  [`${A}/vendas/receipt-action.ts#loadReceipt`]: {
    recusaSilenciosa: "vazio",
    idorSilencioso: "vazio",
    regra: { exige: [["vender", "faturamento"]] },
    muda: false,
    escopo: true,
    chamar: (m, a) => m.loadReceipt(a.mySale.id as never),
    revela: has,
  },
  [`${A}/vendas/[id]/fiscal-actions.ts#emitDocumentAction`]: {
    regra: { exige: [["vender", "notas"]] },
    muda: true,
    escopo: true,
    chamar: (m, a) => m.emitDocumentAction(a.mySale.id as never, "nfce" as never),
  },
  [`${A}/vendas/[id]/fiscal-actions.ts#cancelDocumentAction`]: {
    regra: { exige: ["cancelar_notas"] },
    muda: true,
    escopo: true,
    chamar: (m, a) => m.cancelDocumentAction(a.simulatedDoc.id as never, a.mySale.id as never, {} as never, fd({ reason: "Venda registrada por engano no caixa" }) as never),
  },
  [`${A}/vendas/[id]/fiscal-actions.ts#transmitContingencyAction`]: {
    regra: { exige: [["vender", "notas"]] },
    muda: true,
    escopo: true,
    chamar: (m, a) => m.transmitContingencyAction(a.contingencyDoc.id as never),
  },
  [`${A}/vendas/[id]/fiscal-actions.ts#retryUncertainAction`]: {
    regra: { exige: [["vender", "notas"]] },
    muda: true,
    escopo: true,
    chamar: (m, a) => m.retryUncertainAction(a.uncertainDoc.id as never),
  },
  [`${A}/vendas/[id]/fiscal-actions.ts#contingencyNewNumberAction`]: {
    regra: { exige: [["vender", "notas"]] },
    muda: true,
    escopo: true,
    chamar: (m, a) => m.contingencyNewNumberAction(a.uncertainDoc.id as never),
  },
  [`${A}/vendas/[id]/fiscal-actions.ts#manualCheckAction`]: {
    regra: { exige: ["cancelar_notas"] },
    muda: true,
    escopo: true,
    chamar: (m, a) =>
      m.manualCheckAction(
        a.uncertainDoc.id as never,
        a.thirdSale.id as never,
        {} as never,
        fd({ result: "nao_consta", justification: "Consulta pública da SEFAZ sem a chave em duas tentativas" }) as never,
      ),
  },

  // ---------------- Configurações ----------------
  [`${A}/configuracoes/actions.ts#finishOnboarding`]: {
    regra: { exige: ["configuracoes"] },
    muda: true,
    chamar: (m) => m.finishOnboarding({} as never, fd({ segment: "barbearia", modules: ["servicos", "agenda"] }) as never),
  },
  [`${A}/configuracoes/actions.ts#saveSettings`]: {
    regra: { exige: ["configuracoes"] },
    muda: true,
    chamar: (m) => m.saveSettings({} as never, fd({ segment: "barbearia", modules: ["servicos", "agenda"] }) as never),
  },
  [`${A}/configuracoes/actions.ts#loadSampleData`]: {
    regra: { exige: ["configuracoes"] },
    muda: true,
    chamar: (m) => m.loadSampleData({} as never),
  },
  [`${A}/configuracoes/actions.ts#addCategory`]: {
    regra: { exige: ["configuracoes"] },
    muda: true,
    chamar: (m) => m.addCategory({} as never, fd({ kind: "servico", name: "Categoria nova" }) as never),
  },
  [`${A}/configuracoes/actions.ts#deleteCategory`]: {
    sucessoVazio: true,
    idorSilencioso: "vazio",
    regra: { exige: ["configuracoes"] },
    muda: true,
    escopo: true,
    chamar: (m, a) => m.deleteCategory(a.category.id as never),
  },
  [`${A}/configuracoes/aparencia-actions.ts#setThemeAction`]: {
    regra: { exige: ["configuracoes"] },
    muda: true,
    chamar: (m) => m.setThemeAction("oceano" as never),
  },
  [`${A}/configuracoes/aparencia-actions.ts#saveLogoAction`]: {
    regra: { exige: ["configuracoes"] },
    muda: true,
    chamar: (m) => m.saveLogoAction(fd({ logo: new File([PNG], "logo.png", { type: "image/png" }) }) as never),
  },
  [`${A}/configuracoes/aparencia-actions.ts#removeLogoAction`]: {
    regra: { exige: ["configuracoes"] },
    muda: true,
    preparar: async (a) => {
      const { db, schema } = await import("@/db");
      await db.insert(schema.companyLogos).values({ companyId: a.companyId, mime: "image/png", data: PNG });
    },
    chamar: (m) => m.removeLogoAction(),
  },
  [`${A}/configuracoes/fiscal/actions.ts#saveFiscalSettings`]: {
    regra: { exige: ["configuracoes"] },
    muda: true,
    chamar: (m) => m.saveFiscalSettings({} as never, fd({ environment: "simulacao", nfceEnabled: "on", legalName: "Razão alterada", nfceSeries: "1", dpsSeries: "1", crt: "1", simplesOption: "3" }) as never),
  },
  [`${A}/configuracoes/fiscal/actions.ts#uploadCertificate`]: {
    regra: { exige: ["configuracoes"] },
    muda: true,
    chamar: async (m) => {
      const { selfSignedPfx } = await import("../support/certificado");
      const pfx = selfSignedPfx("12345678000195", "senha-pfx");
      return m.uploadCertificate({} as never, fd({ certificate: new File([new Uint8Array(pfx)], "a1.pfx"), password: "senha-pfx" }) as never);
    },
  },
  [`${A}/configuracoes/fiscal/actions.ts#removeCertificate`]: {
    sucessoVazio: true,
    regra: { exige: ["configuracoes"] },
    muda: true,
    preparar: async (a) => {
      const { db, schema } = await import("@/db");
      const { eq } = await import("drizzle-orm");
      await db.update(schema.fiscalSettings).set({ certSubject: "EMPRESA TESTE", certValidTo: new Date(Date.now() + 86400_000) }).where(eq(schema.fiscalSettings.companyId, a.companyId));
    },
    chamar: (m) => m.removeCertificate(),
  },

  // ---------------- Equipe ----------------
  [`${A}/equipe/actions.ts#createMember`]: {
    regra: { exige: ["equipe"] },
    positivo: ["vender", "caixa", "clientes"],
    muda: true,
    escopo: true,
    chamar: (m, a) => m.createMember({} as never, fd({ name: "Pessoa nova", email: `nova-${a.companyId.slice(0, 8)}@exemplo.test`, password: SENHA, function: a.fn.id, permissions: ["vender"] }) as never),
  },
  [`${A}/equipe/actions.ts#updateMember`]: {
    regra: { exige: ["equipe"] },
    positivo: ["vender", "caixa", "clientes"],
    muda: true,
    escopo: true,
    chamar: (m, a) => m.updateMember(a.colleague.id as never, {} as never, fd({ name: "Colega alterado", active: "on", function: a.fn.id, permissions: ["vender"] }) as never),
  },
  [`${A}/equipe/actions.ts#resetMemberPassword`]: {
    regra: { exige: ["equipe"] },
    positivo: ["vender", "caixa", "clientes"],
    muda: true,
    escopo: true,
    chamar: (m, a) => m.resetMemberPassword(a.colleague.id as never, {} as never, fd({ password: SENHA }) as never),
  },
  [`${A}/equipe/actions.ts#unlockMember`]: {
    regra: { exige: ["equipe"] },
    positivo: ["vender", "caixa", "clientes"],
    muda: true,
    escopo: true,
    preparar: async (a) => {
      const { db, schema } = await import("@/db");
      const { eq } = await import("drizzle-orm");
      // Bloqueio registrado como evento de acesso: desbloquear grava outro.
      await db.update(schema.users).set({ name: `Colega ${a.marca}` }).where(eq(schema.users.id, a.colleague.id));
    },
    chamar: (m, a) => m.unlockMember(a.colleague.id as never),
  },
  [`${A}/equipe/actions.ts#createFunction`]: {
    regra: { exige: ["equipe"] },
    positivo: ["vender", "caixa", "clientes"],
    muda: true,
    chamar: (m) => m.createFunction({} as never, fd({ name: "Função nova", permissions: ["vender", "caixa"] }) as never),
  },
  [`${A}/equipe/actions.ts#updateFunction`]: {
    regra: { exige: ["equipe"] },
    positivo: ["vender", "caixa", "clientes"],
    muda: true,
    escopo: true,
    chamar: (m, a) => m.updateFunction(a.fn.id as never, {} as never, fd({ name: "Função alterada", permissions: ["vender", "clientes"] }) as never),
  },
  [`${A}/equipe/actions.ts#deleteFunction`]: {
    idorSilencioso: "/equipe/funcoes",
    regra: { exige: ["equipe"] },
    positivo: ["vender", "caixa", "clientes"],
    muda: true,
    escopo: true,
    chamar: (m, a) => m.deleteFunction(a.fn.id as never),
  },

  // ---------------- Minha conta ----------------
  [`${A}/conta/actions.ts#changeOwnPassword`]: {
    regra: { conta: true },
    muda: true,
    preparar: async (_a, ator) => setPassword(ator),
    chamar: (m) => m.changeOwnPassword({} as never, fd({ current: SENHA, password: "Outra!Senha-2026x", confirm: "Outra!Senha-2026x" }) as never),
  },
  [`${A}/conta/actions.ts#createRecoveryCode`]: {
    regra: { owner: true },
    muda: true,
    preparar: async (_a, ator) => setPassword(ator),
    chamar: (m) => m.createRecoveryCode({} as never, fd({ recoveryPassword: SENHA }) as never),
  },
  [`${A}/conta/actions.ts#updateOwnProfile`]: {
    regra: { sessao: true },
    muda: true,
    chamar: (m) => m.updateOwnProfile({} as never, fd({ name: "Nome novo" }) as never),
  },
  [`${A}/conta/actions.ts#logoutEverywhere`]: {
    regra: { sessao: true },
    muda: true,
    okRedirect: "/login",
    chamar: (m) => m.logoutEverywhere(),
  },

  // ---------------- Entrada (sem sessão) ----------------
  [`${AUTH}#signupAction`]: { regra: { publico: "Cadastro de empresa nova: cria a própria empresa, nunca mexe em outra." }, muda: true, chamar: async () => null },
  [`${AUTH}#loginAction`]: { regra: { publico: "Entrar: confere e-mail e senha, com limite de tentativas." }, muda: true, chamar: async () => null },
  [`${AUTH}#logoutAction`]: { regra: { publico: "Sair: só apaga o cookie de quem chama." }, muda: false, chamar: async () => null },
  [`${AUTH}#recoverPasswordAction`]: { regra: { publico: "Recuperar a senha com o código impresso do administrador." }, muda: true, chamar: async () => null },
};

// Ids fixos por empresa para registros criados no preparo.
const fixed = (prefix: string) => (a: Seeded) => `${prefix}${a.companyId.slice(8)}`;
const CLIENTE_SOLTO = fixed("c0000001");
const PRODUTO_SOLTO = fixed("d0000001");
const SERVICO_SOLTO = fixed("e0000001");

async function notOnboarded(a: Seeded) {
  const { db, schema } = await import("@/db");
  const { eq } = await import("drizzle-orm");
  await db.update(schema.companies).set({ onboardedAt: null }).where(eq(schema.companies.id, a.companyId));
}

async function withLogo(a: Seeded) {
  const { db, schema } = await import("@/db");
  await db.insert(schema.companyLogos).values({ companyId: a.companyId, mime: "image/png", data: PNG });
}

async function setPassword(userId: string) {
  const { db, schema } = await import("@/db");
  const { eq } = await import("drizzle-orm");
  const bcrypt = (await import("bcryptjs")).default;
  await db.update(schema.users).set({ passwordHash: await bcrypt.hash(SENHA, 4) }).where(eq(schema.users.id, userId));
}

/** Páginas: o que cada uma exige para abrir. */
export type Pagina = {
  regra: Regra;
  params?: (a: Seeded) => Record<string, string>;
  /** Filtros da URL para a tela mostrar os registros do seed. */
  busca?: Record<string, string>;
  preparar?: (a: Seeded) => Promise<void>;
  provisoria?: boolean;
  /**
   * A tela não mostra nome de registro da empresa (formulário vazio, totais, números), com o motivo. Sem
   * isto, a matriz exige que a tela mostre dado da própria empresa: prova de que a busca por dado de outra
   * empresa olhou o conteúdo de verdade.
   */
  semDado?: string;
};

export const PAGINAS: Record<string, Pagina> = {
  "src/app/(app)/agenda/[id]/page.tsx": { regra: { exige: ["agenda"] }, params: (a) => ({ id: a.appointment.id }) },
  "src/app/(app)/agenda/folgas/[id]/page.tsx": { regra: { exige: ["agenda"] }, params: (a) => ({ id: a.block.id }) },
  "src/app/(app)/agenda/folgas/nova/page.tsx": { regra: { exige: ["agenda"] } },
  "src/app/(app)/agenda/folgas/page.tsx": { regra: { exige: ["agenda"] } },
  "src/app/(app)/agenda/novo/page.tsx": { regra: { exige: ["agenda"] } },
  "src/app/(app)/agenda/page.tsx": { regra: { exige: ["agenda"] } },
  "src/app/(app)/aparelhos/page.tsx": { regra: { sessao: true } },
  "src/app/(app)/caixa/[id]/page.tsx": { regra: { exige: ["faturamento"] }, params: (a) => ({ id: a.cash.id }) },
  "src/app/(app)/caixa/page.tsx": { regra: { exige: ["caixa"] } },
  "src/app/(app)/clientes/[id]/page.tsx": { regra: { exige: ["clientes"] }, params: (a) => ({ id: a.customer.id }) },
  "src/app/(app)/clientes/novo/page.tsx": { regra: { exige: ["clientes"] }, semDado: "formulário vazio" },
  "src/app/(app)/clientes/page.tsx": { regra: { exige: ["clientes"] } },
  "src/app/(app)/compras/[id]/editar/page.tsx": { regra: { exige: ["compras"] }, params: (a) => ({ id: a.purchase.id }) },
  "src/app/(app)/compras/[id]/page.tsx": { regra: { exige: ["compras"] }, params: (a) => ({ id: a.purchase.id }) },
  "src/app/(app)/compras/importar/page.tsx": { regra: { exige: ["compras"] } },
  "src/app/(app)/compras/nova/page.tsx": { regra: { exige: ["compras"] } },
  "src/app/(app)/compras/page.tsx": { regra: { exige: ["compras"] } },
  "src/app/(app)/configuracoes/fiscal/page.tsx": { regra: { exige: ["configuracoes"] } },
  "src/app/(app)/configuracoes/page.tsx": { regra: { exige: ["configuracoes"] } },
  "src/app/(app)/conta/page.tsx": { regra: { sessao: true } },
  "src/app/(app)/crediario/[id]/page.tsx": { regra: { exige: ["crediario"] }, params: (a) => ({ id: a.customer.id }) },
  "src/app/(app)/crediario/page.tsx": { regra: { exige: ["crediario"] } },
  "src/app/(app)/equipe/[id]/page.tsx": { regra: { exige: ["equipe"] }, params: (a) => ({ id: a.colleague.id }) },
  "src/app/(app)/equipe/funcoes/[id]/page.tsx": { regra: { exige: ["equipe"] }, params: (a) => ({ id: a.fn.id }) },
  "src/app/(app)/equipe/funcoes/nova/page.tsx": { regra: { exige: ["equipe"] }, semDado: "formulário vazio" },
  "src/app/(app)/equipe/funcoes/page.tsx": { regra: { exige: ["equipe"] } },
  "src/app/(app)/equipe/novo/page.tsx": { regra: { exige: ["equipe"] } },
  "src/app/(app)/equipe/page.tsx": { regra: { exige: ["equipe"] } },
  "src/app/(app)/estoque/inventario/page.tsx": { regra: { exige: ["estoque"] } },
  "src/app/(app)/estoque/movimentacoes/page.tsx": { regra: { exige: ["estoque"] }, semDado: "o seed não tem movimentação de estoque" },
  "src/app/(app)/estoque/page.tsx": { regra: { exige: ["estoque"] } },
  "src/app/(app)/financeiro/[id]/page.tsx": { regra: { exige: ["financeiro"] }, params: (a) => ({ id: a.entry.id }) },
  "src/app/(app)/financeiro/fluxo/page.tsx": { regra: { exige: ["financeiro"] }, semDado: "fluxo de caixa: só totais por dia" },
  "src/app/(app)/financeiro/nova/page.tsx": { regra: { exige: ["financeiro"] }, semDado: "formulário vazio" },
  "src/app/(app)/financeiro/page.tsx": { regra: { exige: ["financeiro"] }, busca: { tipo: "pagar" } },
  "src/app/(app)/fornecedores/[id]/page.tsx": { regra: { exige: ["compras"] }, params: (a) => ({ id: a.supplier.id }) },
  "src/app/(app)/fornecedores/novo/page.tsx": { regra: { exige: ["compras"] }, semDado: "formulário vazio" },
  "src/app/(app)/fornecedores/page.tsx": { regra: { exige: ["compras"] } },
  "src/app/(app)/notas/page.tsx": { regra: { exige: ["notas"] }, semDado: "lista número, série e valor das notas, sem nomes" },
  "src/app/(app)/painel/page.tsx": { regra: { sessao: true } },
  "src/app/(app)/pdv/page.tsx": { regra: { exige: ["vender"] } },
  "src/app/(app)/producao/[id]/page.tsx": { regra: { exige: ["producao"] }, params: (a) => ({ id: a.production.id }) },
  "src/app/(app)/producao/nova/page.tsx": { regra: { exige: ["producao"] } },
  "src/app/(app)/producao/page.tsx": { regra: { exige: ["producao"] } },
  "src/app/(app)/produtos/[id]/page.tsx": { regra: { exige: ["consulta"] }, params: (a) => ({ id: a.product.id }) },
  "src/app/(app)/produtos/[id]/receita/page.tsx": { regra: { exige: ["ficha_tecnica"] }, params: (a) => ({ id: a.product.id }) },
  "src/app/(app)/produtos/novo/page.tsx": { regra: { exige: ["produtos"] } },
  "src/app/(app)/produtos/page.tsx": { regra: { exige: ["consulta"] } },
  "src/app/(app)/profissionais/[id]/page.tsx": { regra: { exige: ["agenda"] }, params: (a) => ({ id: a.professional.id }) },
  "src/app/(app)/profissionais/novo/page.tsx": { regra: { exige: ["agenda"] }, semDado: "formulário vazio" },
  "src/app/(app)/profissionais/page.tsx": { regra: { exige: ["agenda"] } },
  "src/app/(app)/relatorios/contador/page.tsx": { regra: { exige: ["relatorios", "notas"] }, semDado: "só totais do mês, sem nome de cliente ou produto" },
  "src/app/(app)/relatorios/page.tsx": { regra: { exige: ["relatorios"] }, busca: { por: "produto" } },
  "src/app/(app)/servicos/[id]/page.tsx": { regra: { exige: ["consulta"] }, params: (a) => ({ id: a.service.id }) },
  "src/app/(app)/servicos/novo/page.tsx": { regra: { exige: ["servicos"] }, semDado: "formulário vazio" },
  "src/app/(app)/servicos/page.tsx": { regra: { exige: ["consulta"] } },
  "src/app/(app)/vendas/[id]/page.tsx": { regra: { exige: [["vender", "faturamento"]] }, params: (a) => ({ id: a.mySale.id }) },
  "src/app/(app)/vendas/page.tsx": { regra: { exige: [["vender", "faturamento"]] } },
  "src/app/(auth)/cadastro/page.tsx": { regra: { publico: "Formulário de cadastro, sem dado de empresa." } },
  "src/app/(auth)/login/page.tsx": { regra: { publico: "Formulário de entrada, sem dado de empresa." } },
  "src/app/(auth)/recuperar/page.tsx": { regra: { publico: "Formulário de recuperação, sem dado de empresa." } },
  "src/app/(print)/vendas/[id]/cupom/page.tsx": { regra: { exige: [["vender", "faturamento"]] }, params: (a) => ({ id: a.mySale.id }) },
  // Só antes do cadastro inicial; depois volta para o painel.
  "src/app/(setup)/configurar/page.tsx": { regra: { exige: ["configuracoes"] }, preparar: notOnboarded },
  "src/app/(setup)/trocar-senha/page.tsx": { regra: { conta: true }, provisoria: true , semDado: "formulário de senha" },
  "src/app/page.tsx": { regra: { publico: "Página de apresentação do produto." } },
};

/** Rotas que respondem dados ou arquivos. */
export type Resposta = { status: number; body: string; bytes: Buffer; type: string | null };
export type Rota = {
  regra: Regra;
  url: (a: Seeded) => string;
  params?: (a: Seeded) => Record<string, string>;
  preparar?: (a: Seeded) => Promise<void>;
  /** Contrato do sucesso com o acesso mínimo: status, tipo e conteúdo. */
  espera: (r: Resposta, a: Seeded) => boolean;
  /** Status aceitos como recusa (nunca 500). */
  recusa: number[];
};

export const ROTAS: Record<string, Rota> = {
  "src/app/(app)/busca/[tipo]/route.ts#GET": {
    regra: { exige: [["clientes", "agenda", "vender", "financeiro"]] },
    url: (a) => `http://erp.test/busca/clientes?q=${encodeURIComponent(a.marca)}`,
    params: () => ({ tipo: "clientes" }),
    espera: (r, a) => r.status === 200 && (JSON.parse(r.body) as { id: string }[]).some((o) => o.id === a.customer.id),
    recusa: [401, 403],
  },
  "src/app/(app)/notas/[id]/xml/route.ts#GET": {
    // Abre a venda (canReachSale): quem vende baixa o das próprias vendas; com faturamento (ou notas, que inclui faturamento), o de todas.
    regra: { exige: [["vender", "faturamento"]] },
    url: (a) => `http://erp.test/notas/${a.simulatedDoc.id}/xml`,
    params: (a) => ({ id: a.simulatedDoc.id }),
    espera: (r, a) => r.status === 200 && (r.type ?? "").startsWith("application/json") && r.body.includes(`Razão ${a.marca}`),
    recusa: [401, 404],
  },
  "src/app/(app)/relatorios/exportar/route.ts#GET": {
    regra: { exige: ["relatorios"] },
    url: () => `http://erp.test/relatorios/exportar?por=produto`,
    espera: (r, a) => r.status === 200 && (r.type ?? "").startsWith("text/csv") && r.body.includes(a.product.name),
    recusa: [403],
  },
  "src/app/(app)/relatorios/contador/baixar/route.ts#GET": {
    // Leva os XMLs das notas da empresa toda: exige também a lista de notas.
    regra: { exige: ["relatorios", "notas"] },
    url: () => `http://erp.test/relatorios/contador/baixar?mes=${todayISO().slice(0, 7)}`,
    // As notas da semente não são de produção: sai a planilha sozinha.
    espera: (r, a) =>
      r.status === 200 && (r.type ?? "").includes("spreadsheetml") && sheetRows(readZip(r.bytes), "Produtos").flat().includes(a.product.name),
    recusa: [403],
  },
  "src/app/api/health/route.ts#GET": {
    regra: { publico: "Monitor de disponibilidade: responde só se app e banco estão no ar." },
    url: () => "http://erp.test/api/health",
    espera: (r) => r.status === 200 && (JSON.parse(r.body) as { ok: boolean; db: string }).ok === true,
    recusa: [],
  },
  "src/app/logo/route.ts#GET": {
    regra: { conta: true },
    url: () => "http://erp.test/logo",
    preparar: withLogo,
    espera: (r) => r.status === 200 && r.type === "image/png" && r.bytes.equals(PNG),
    recusa: [404],
  },
};
