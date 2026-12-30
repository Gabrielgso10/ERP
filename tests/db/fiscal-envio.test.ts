/**
 * Envio da NFC-e com um emissor de mentira e o banco de verdade: falhas sem resposta, 403, reenvio,
 * contingência com número novo e duas telas enviando ao mesmo tempo. Nada sai para a SEFAZ.
 */
import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";
import { Agent } from "node:https";
import { randomUUID } from "node:crypto";
import { chaveDeAcesso, type Json } from "@/lib/fiscal/emissor";
import type { FiscalConfig, FiscalSale } from "@/lib/fiscal/venda";

vi.mock("server-only", () => ({}));

const CONFIG: FiscalConfig = {
  environment: "homologacao",
  legalName: "PADARIA TESTE LTDA",
  tradeName: "Pão Quente",
  cnpj: "11222333000181",
  stateRegistration: "123456789012",
  municipalRegistration: null,
  crt: 1,
  simplesOption: 3,
  cityIbge: "3550308",
  street: "Rua A",
  number: "10",
  complement: null,
  district: "Centro",
  city: "São Paulo",
  state: "SP",
  zipCode: "01001000",
  phone: null,
  defaultCfop: "5102",
  defaultCsosn: "102",
  defaultNcm: "19052090",
  defaultServiceCode: null,
  cscId: 1,
  hasCsc: true,
  hasCertificate: true,
  certValidTo: new Date("2030-01-01"),
};

const settings = { cnpj: CONFIG.cnpj, state: CONFIG.state, environment: "homologacao" as string, nfceEnabled: true, nfseEnabled: false, nfceSeries: "1", dpsSeries: "1", autoEmit: false };

vi.mock("@/server/fiscal/settings", () => ({
  getFiscalSettings: async () => settings,
  toFiscalConfig: () => CONFIG,
}));

vi.mock("@/lib/fiscal/venda", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/fiscal/venda")>();
  // A venda do banco é mínima; a nota é montada com itens fixos e o id real.
  const fixed = (id: string): FiscalSale => ({
    id,
    number: 1,
    createdAt: new Date(),
    discountCents: 0,
    totalCents: 1000,
    changeCents: 0,
    customer: null,
    payments: [{ method: "pix", amountCents: 1000 }],
    items: [{ kind: "product", code: "PAO", description: "Pão", unit: "UN", quantity: "1.000", unitPriceCents: 1000, totalCents: 1000, ncm: "19052090" }],
  });
  return {
    ...actual,
    saleToNfce: (sale: FiscalSale, config: FiscalConfig) => actual.saleToNfce({ ...fixed(sale.id), customer: sale.customer }, config),
    itemsMissingNcm: () => [],
    fiscalProblems: () => [],
  };
});

type Handler = (payload: Json) => Promise<Json[]>;
const calls: Json[] = [];
let autorizacao: Handler = async () => [];
let cancelar: (p: Json) => Promise<Json> = async () => ({});
let transmissao: Handler = async () => [];
/** XML assinado que o emissor devolve na contingência. */
let offlineXml: (p: Json) => string = JSON.stringify;

// No ensaio da guarda, usa-se o cliente da aplicação e simula-se apenas sua fronteira com o SDK.
const sdk = vi.hoisted(() => ({
  ambiente: vi.fn(),
  agente: vi.fn(() => new Agent()),
  autorizar: vi.fn(),
  transmitir: vi.fn(),
}));
vi.mock("@nfewizard/nfce", () => ({
  NFCEWizard: class {
    NFE_LoadEnvironment = sdk.ambiente;
    getEnvironment() { return { getHttpAgent: sdk.agente }; }
    NFCE_Autorizacao = sdk.autorizar;
    NFCE_TransmitirContingencia = sdk.transmitir;
  },
}));
vi.mock("@/server/fiscal/crypto", () => ({ decrypt: () => Buffer.alloc(0), decryptText: () => "teste" }));
vi.mock("@/server/fiscal/workdir", () => ({ workDir: () => "teste" }));

vi.mock("@/server/fiscal/clients", () => ({
  nfceClient: vi.fn(async () => ({
    NFCE_Autorizacao: async (p: Json) => {
      calls.push(p);
      const ide = p.NFe[0].infNFe.ide;
      if (ide.tpEmis === 9) return [{ ...answer("000", "Emitida em contingência", p, { verAplic: "contingencia" })[0], xmlAssinado: offlineXml(p) }];
      return autorizacao(p);
    },
    NFCE_TransmitirContingencia: async (p: Json) => transmissao(p),
    NFCE_Cancelamento: (p: Json) => cancelar(p),
  })),
  // A nota sintética assinada leva o conteúdo em comentário, para o teste refazer o envio.
  contingencyPayloadFromXml: async (xml: string) => JSON.parse(xml.match(/<!--([\s\S]*)-->/)?.[1] ?? xml),
  nfseClient: async () => ({}),
}));

function answer(cStat: string, xMotivo: string, payload: Json, extra: Json = {}): Json[] {
  return [{ protNFe: { infProt: { cStat, xMotivo, chNFe: chaveDeAcesso(payload), ...extra } }, xmlAssinado: JSON.stringify(payload) }];
}
const fail = (message: string): Handler => async () => {
  throw new Error(message);
};

const hasDb = Boolean(process.env.DATABASE_URL);

describe.skipIf(!hasDb)("envio da NFC-e com emissor de teste", async () => {
  const { db, schema } = await import("@/db");
  const { eq } = await import("drizzle-orm");
  const emit = await import("@/server/fiscal/emit");
  const companies: string[] = [];

  async function newSale() {
    const companyId = randomUUID();
    companies.push(companyId);
    await db.insert(schema.companies).values({ id: companyId, name: "Teste envio fiscal" });
    const [cash] = await db.insert(schema.cashRegisters).values({ companyId }).returning();
    const [sale] = await db
      .insert(schema.sales)
      .values({ companyId, number: 1, cashRegisterId: cash.id, subtotalCents: 1000, totalCents: 1000 })
      .returning();
    return { session: { companyId, userId: null as unknown as string }, saleId: sale.id };
  }
  const docs = async (saleId: string) =>
    db.select().from(schema.fiscalDocuments).where(eq(schema.fiscalDocuments.saleId, saleId)).orderBy(schema.fiscalDocuments.number);

  beforeEach(() => {
    calls.length = 0;
    cancelar = async () => ({});
    offlineXml = JSON.stringify;
    settings.environment = "homologacao";
    autorizacao = async (p) => answer("100", "Autorizado o uso da NF-e", p, { nProt: "135260000000001" });
    transmissao = async (p) => answer("100", "Autorizado o uso da NF-e", p, { nProt: "135260000000002" });
  });

  afterAll(async () => {
    for (const id of companies) {
      await db.delete(schema.fiscalDocuments).where(eq(schema.fiscalDocuments.companyId, id));
      await db.delete(schema.sales).where(eq(schema.sales.companyId, id));
      await db.delete(schema.companies).where(eq(schema.companies.id, id));
    }
  });

  it.each([false, true])("guarda TLS bloqueia antes do envio, inclusive em contingência (offlineOnly=%s)", async (offlineOnly) => {
    const clients = await import("@/server/fiscal/clients");
    const real = await vi.importActual<typeof clients>("@/server/fiscal/clients");
    const { session, saleId } = await newSale();
    vi.clearAllMocks();
    vi.mocked(clients.nfceClient).mockImplementationOnce((config) =>
      real.nfceClient({ ...config, companyId: session.companyId, certEnc: "teste", certPasswordEnc: "teste", cscEnc: "teste", cscId: 1 }),
    );

    const doc = await emit.emitForSale(session, saleId, "nfce", { offlineOnly });
    expect(sdk.ambiente).toHaveBeenCalledOnce();
    expect(sdk.agente).toHaveBeenCalledOnce();
    expect(sdk.autorizar).not.toHaveBeenCalled();
    expect(sdk.transmitir).not.toHaveBeenCalled();
    expect(clients.nfceClient).toHaveBeenCalledOnce();
    expect(calls).toHaveLength(0);
    expect(doc.message).toMatch(/^Não enviada: NFC-e bloqueada/);
    expect(await docs(saleId)).toEqual([expect.objectContaining({
      id: doc.id, status: "erro", message: doc.message, sendingUntil: null,
      needsCheck: false, protocol: null, xml: null,
    })]);
  });

  const motivo = "Venda registrada em duplicidade";
  function retorno(p: Json, extra: Json = {}) {
    return { response: [{
      cStat: "128", idLote: String(p.idLote), tpAmb: "2",
      retEvento: { infEvento: {
        tpAmb: "2", cStat: "135", chNFe: p.evento[0].chNFe, tpEvento: "110111",
        nSeqEvento: "1", nProt: "135260000000555", ...extra,
      } },
    }] };
  }

  it.each([
    ["vazio", async () => ({})],
    ["só lote", async () => ({ response: [{ cStat: "128" }] })],
    ["chave", async (p: Json) => retorno(p, { chNFe: "9".repeat(44) })],
    ["ambiente", async (p: Json) => retorno(p, { tpAmb: "1" })],
    ["tipo", async (p: Json) => retorno(p, { tpEvento: "110112" })],
    ["sequência", async (p: Json) => retorno(p, { nSeqEvento: "2" })],
    ["protocolo", async (p: Json) => retorno(p, { nProt: "123" })],
    ["protocolo da autorização", async (p: Json) => retorno(p, { nProt: "135260000000001" })],
    ["outro lote", async (p: Json) => retorno({ ...p, idLote: 1 })],
    ["múltiplos eventos", async (p: Json) => {
      const value = retorno(p);
      const batch = value.response[0];
      return { response: [{ ...batch, retEvento: [batch.retEvento, batch.retEvento] }] };
    }],
    ["rejeição", async (p: Json) => retorno(p, { cStat: "573" })],
    ["não vinculado", async (p: Json) => retorno(p, { cStat: "136" })],
    ["timeout", async () => { throw new Error("ETIMEDOUT privado"); }],
  ] as const)("cancelamento %s exige conciliação e bloqueia repetição", async (_, responder) => {
    const { session, saleId } = await newSale();
    const doc = await emit.emitForSale(session, saleId, "nfce");
    const send = vi.fn(responder);
    cancelar = send;
    await expect(emit.cancelDocument(session, doc.id, motivo)).rejects.toThrow(/sem confirmação/);
    await expect(emit.cancelDocument(session, doc.id, motivo)).rejects.toThrow(/indisponível/);
    expect(send).toHaveBeenCalledTimes(1);
    const [after] = await docs(saleId);
    expect(after).toMatchObject({ status: "autorizado", needsCheck: true, canceledAt: null, protocol: doc.protocol });
    expect(after.message).not.toContain("privado");
    expect((await emit.emitForSale(session, saleId, "nfce")).id).toBe(doc.id);
  });

  it("recusa explícita do cancelamento (501) libera nova tentativa e fica registrada", async () => {
    const { session, saleId } = await newSale();
    const doc = await emit.emitForSale(session, saleId, "nfce");
    cancelar = async (p) => retorno(p, { cStat: "501", xMotivo: "Rejeição: Prazo de cancelamento superior ao previsto" });
    await expect(emit.cancelDocument(session, doc.id, motivo)).rejects.toThrow(/recusado pela SEFAZ: 501/);
    const [after] = await docs(saleId);
    expect(after).toMatchObject({ status: "autorizado", needsCheck: false, cancelEvent: null });
    expect(after.checkLog).toEqual([expect.objectContaining({ resultado: "recusado", cStat: "501" })]);
    cancelar = async (p) => retorno(p);
    expect((await emit.cancelDocument(session, doc.id, motivo)).status).toBe("cancelado");
  });

  it("conferência manual: gestão registra o que a consulta pública mostra, com regras e histórico", async () => {
    const owner = (s: { companyId: string; userId: string }) => ({ ...s, name: "Dona" });
    const justification = "Consultado no portal da SEFAZ-SP em 27/12 às 10h";
    // Sem resposta: "não consta" só depois de 30 minutos; "consta autorizada" exige protocolo.
    const a = await newSale();
    autorizacao = fail("ETIMEDOUT");
    const uncertain = await emit.emitForSale(a.session, a.saleId, "nfce");
    expect(emit.manualCheckOptions(uncertain)).toEqual(["autorizada", "nao_consta"]);
    await expect(emit.recordManualCheck(owner(a.session), uncertain.id, { result: "nao_consta", justification })).rejects.toThrow(/30 minutos/);
    await expect(emit.recordManualCheck(owner(a.session), uncertain.id, { result: "autorizada", protocol: "123", justification })).rejects.toThrow(/15 ou 17 dígitos/);
    await expect(emit.recordManualCheck(owner(a.session), uncertain.id, { result: "autorizada", protocol: "135260000000321", justification: "curta" })).rejects.toThrow(/justificativa/);
    await expect(emit.recordManualCheck({ ...owner(a.session), companyId: randomUUID() }, uncertain.id, { result: "autorizada", protocol: "135260000000321", justification })).rejects.toThrow(/não encontrada/);
    const ok = await emit.recordManualCheck(owner(a.session), uncertain.id, { result: "autorizada", protocol: "135260000000321", justification });
    expect(ok).toMatchObject({ status: "autorizado", needsCheck: false, protocol: "135260000000321" });
    expect(ok.checkLog).toEqual([expect.objectContaining({ resultado: "autorizada", justificativa: justification, nome: "Dona", situacaoAnterior: "processando" })]);
    await expect(emit.recordManualCheck(owner(a.session), uncertain.id, { result: "autorizada", protocol: "135260000000321", justification })).rejects.toThrow(/situação atual/);

    // Não consta, depois do prazo: sai da conferência e o número fica para inutilizar.
    const b = await newSale();
    const late = await emit.emitForSale(b.session, b.saleId, "nfce");
    await db.update(schema.fiscalDocuments).set({ createdAt: new Date(Date.now() - 31 * 60_000) }).where(eq(schema.fiscalDocuments.id, late.id));
    const gone = await emit.recordManualCheck(owner(b.session), late.id, { result: "nao_consta", justification });
    expect(gone).toMatchObject({ status: "erro", needsCheck: false });
    expect(gone.message).toMatch(/inutilização/);
    autorizacao = async (p) => answer("100", "Autorizado", p, { nProt: "135260000000444" });
    expect((await emit.emitForSale(b.session, b.saleId, "nfce")).status).toBe("autorizado");

    // Em produção a ausência só vale depois de 24 horas.
    const p = await newSale();
    autorizacao = fail("ETIMEDOUT");
    const prod = await emit.emitForSale(p.session, p.saleId, "nfce");
    await db.update(schema.fiscalDocuments).set({ environment: "producao", createdAt: new Date(Date.now() - 23 * 3600_000) }).where(eq(schema.fiscalDocuments.id, prod.id));
    await expect(emit.recordManualCheck(owner(p.session), prod.id, { result: "nao_consta", justification })).rejects.toThrow(/24 horas/);
    await db.update(schema.fiscalDocuments).set({ createdAt: new Date(Date.now() - 25 * 3600_000) }).where(eq(schema.fiscalDocuments.id, prod.id));
    expect((await emit.recordManualCheck(owner(p.session), prod.id, { result: "nao_consta", justification })).needsCheck).toBe(false);
    autorizacao = async (pl) => answer("100", "Autorizado", pl, { nProt: "135260000000445" });

    // Cancelamento sem confirmação: gestão registra que consta cancelada.
    const c = await newSale();
    const auth = await emit.emitForSale(c.session, c.saleId, "nfce");
    cancelar = async () => ({});
    await expect(emit.cancelDocument(c.session, auth.id, motivo)).rejects.toThrow(/sem confirmação/);
    const [pending] = await docs(c.saleId);
    expect(emit.manualCheckOptions(pending)).toEqual(["cancelada", "cancelamento_nao_registrado"]);
    await expect(emit.recordManualCheck(owner(c.session), auth.id, { result: "cancelada", protocol: auth.protocol!, justification })).rejects.toThrow(/diferente/);
    const canceled = await emit.recordManualCheck(owner(c.session), auth.id, { result: "cancelada", protocol: "135260000000999", justification });
    expect(canceled).toMatchObject({ status: "cancelado", needsCheck: false });
  });

  it("conferência manual não corre com cancelamento em voo e ausência pontual não basta", async () => {
    const { session, saleId } = await newSale();
    const owner = { ...session, name: "Dona" };
    const justification = "Consultado no portal da SEFAZ em 27/12 às 11h";
    const doc = await emit.emitForSale(session, saleId, "nfce");
    const entered = Promise.withResolvers<void>();
    const finish = Promise.withResolvers<void>();
    cancelar = async (p) => {
      entered.resolve();
      await finish.promise;
      return retorno(p);
    };
    const inFlight = emit.cancelDocument(session, doc.id, motivo);
    await entered.promise;
    // Pedido em voo: nenhuma conferência manual passa.
    await expect(emit.recordManualCheck(owner, doc.id, { result: "cancelada", protocol: "135260000000888", justification })).rejects.toThrow(/sendo enviada/);
    finish.resolve();
    expect((await inFlight).status).toBe("cancelado");

    // Sem confirmação: "cancelamento não consta" só 30 minutos depois do pedido.
    const b = await newSale();
    const auth = await emit.emitForSale(b.session, b.saleId, "nfce");
    cancelar = async () => ({});
    await expect(emit.cancelDocument(b.session, auth.id, motivo)).rejects.toThrow(/sem confirmação/);
    await expect(emit.recordManualCheck({ ...b.session, name: "Dona" }, auth.id, { result: "cancelamento_nao_registrado", justification })).rejects.toThrow(/30 minutos desde o pedido/);
  });

  it("resposta após o prazo não confirma nem libera a reserva", async () => {
    const { session, saleId } = await newSale();
    const doc = await emit.emitForSale(session, saleId, "nfce");
    const entered = Promise.withResolvers<void>();
    const finish = Promise.withResolvers<void>();
    cancelar = async (p) => {
      entered.resolve();
      await finish.promise;
      return retorno(p);
    };
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    try {
      const result = expect(emit.cancelDocument(session, doc.id, motivo)).rejects.toThrow(/sem confirmação/);
      await entered.promise;
      await vi.advanceTimersByTimeAsync(35001);
      await result;
    } finally {
      vi.useRealTimers();
      finish.resolve();
    }
    await expect(emit.cancelDocument(session, doc.id, motivo)).rejects.toThrow(/indisponível/);
    expect((await docs(saleId))[0]).toMatchObject({ status: "autorizado", needsCheck: true, canceledAt: null });
  });

  it("cancelamento único, vinculado e com protocolo próprio", async () => {
    const { session, saleId } = await newSale();
    const doc = await emit.emitForSale(session, saleId, "nfce");
    const entered = Promise.withResolvers<void>();
    const finish = Promise.withResolvers<void>();
    let sent = 0;
    cancelar = async (p) => {
      sent++;
      entered.resolve();
      await finish.promise;
      return retorno(p);
    };
    await expect(emit.cancelDocument({ ...session, companyId: randomUUID() }, doc.id, motivo)).rejects.toThrow(/não encontrada/);
    const a = emit.cancelDocument(session, doc.id, motivo);
    await entered.promise;
    await expect(emit.cancelDocument(session, doc.id, motivo)).rejects.toThrow(/indisponível/);
    finish.resolve();
    const result = await a;
    expect(sent).toBe(1);
    expect(result).toMatchObject({
      status: "cancelado", needsCheck: false, protocol: doc.protocol,
      cancelEvent: { protocolo: "135260000000555", chave: doc.accessKey, tipo: "110111" },
    });
  });

  it.each<[string, string | undefined, boolean]>([
    ["confere", undefined, true],
    ["data impossível no retorno", "2026-02-31T12:10:05-03:00", false],
  ])("cancelamento confirmado, comprovante: %s", async (_caso, data, completo) => {
    const { estadoCancelamento, xmlDoCancelamento } = await import("@/server/fiscal/comprovante-cancelamento");
    const { trocaCancelamento } = await import("../support/evento");
    const { session, saleId } = await newSale();
    const doc = await emit.emitForSale(session, saleId, "nfce");
    const send = vi.fn(async (p: Json) => ({ ...retorno(p), troca: trocaCancelamento(p as never, "135260000000555", data) }));
    cancelar = send;
    const result = await emit.cancelDocument(session, doc.id, motivo);
    // Sem comprovante, o cancelamento vale do mesmo jeito e não é pedido de novo.
    expect(result).toMatchObject({ status: "cancelado", needsCheck: false, cancelEvent: { protocolo: "135260000000555" } });
    expect(estadoCancelamento(result)).toBe(completo ? "completo" : "nao_comprovado");
    if (!completo) expect(result.cancelEvent).toMatchObject({ naoComprovado: { retido: false } });
    expect(xmlDoCancelamento(result) !== null).toBe(completo);
    await expect(emit.cancelDocument(session, doc.id, motivo)).rejects.toThrow(/indisponível/);
    expect(send).toHaveBeenCalledTimes(1);
  });

  it("preserva somente os trechos vinculados quando a autorização usa o formato estendido", async () => {
    const { estadoCancelamento, xmlDoCancelamento } = await import("@/server/fiscal/comprovante-cancelamento");
    const { trocaCancelamento } = await import("../support/evento");
    const { session, saleId } = await newSale();
    autorizacao = async (p) => answer("100", "Autorizado", p, { nProt: "13526000000000016" });
    const doc = await emit.emitForSale(session, saleId, "nfce");
    const send = vi.fn(async (p: Json) => ({ ...retorno(p), troca: trocaCancelamento(p as never, "135260000000555") }));
    cancelar = send;
    await emit.cancelDocument(session, doc.id, motivo);
    const [saved] = await docs(saleId);
    const { troca } = await send.mock.results[0].value;
    expect(saved).toMatchObject({ status: "cancelado", needsCheck: false });
    expect(saved.cancelEvent).not.toHaveProperty("xml");
    expect(saved.cancelEvent).toMatchObject({
      naoComprovado: {
        retido: true,
        evento: troca.enviado.match(/<evento [\s\S]*<\/evento>/)![0],
        retorno: troca.recebido.match(/<retEvento [\s\S]*<\/retEvento>/)![0],
      },
    });
    expect(estadoCancelamento(saved)).toBe("nao_comprovado");
    expect(xmlDoCancelamento(saved)).toBeNull();
    await expect(emit.cancelDocument(session, doc.id, motivo)).rejects.toThrow(/indisponível/);
    expect(send).toHaveBeenCalledTimes(1);
  });

  it("bloqueia ambiente trocado, substituição e NFS-e antes de chamar o cliente", async () => {
    const { session, saleId } = await newSale();
    const doc = await emit.emitForSale(session, saleId, "nfce");
    const table = schema.fiscalDocuments;
    const send = vi.fn(async () => ({}));
    cancelar = send;
    settings.environment = "producao";
    await expect(emit.cancelDocument(session, doc.id, motivo)).rejects.toThrow(/ambiente/);
    settings.environment = "homologacao";
    await db.update(table).set({ status: "erro", needsCheck: true }).where(eq(table.id, doc.id));
    await expect(emit.cancelDocument(session, doc.id, motivo)).rejects.toThrow(/substituição/);
    await db.update(table).set({ kind: "nfse", status: "autorizado", needsCheck: false }).where(eq(table.id, doc.id));
    await expect(emit.cancelDocument(session, doc.id, motivo)).rejects.toThrow(/NFS-e/);
    expect(send).not.toHaveBeenCalled();
  });

  it.each(["204", "539", "100", ""])("resposta %s sem protocolo mantém a chave para conferência", async (code) => {
    const { session, saleId } = await newSale();
    autorizacao = async (p) => answer(code, "Inconclusiva", p, { chNFe: undefined });
    const doc = await emit.emitForSale(session, saleId, "nfce");
    expect(doc).toMatchObject({ status: "processando", needsCheck: true, accessKey: chaveDeAcesso(calls[0]) });
  });

  it.each([{ chNFe: "9".repeat(44), nProt: "135260000000123" }, { nProt: "123" }])(
    "não confirma 100 com chave ou protocolo inválido %o",
    async (extra) => {
      const { session, saleId } = await newSale();
      autorizacao = async (p) => answer("100", "Autorizado", p, extra);
      const doc = await emit.emitForSale(session, saleId, "nfce");
      const retry = await emit.retryUncertain(session, doc.id);
      expect(retry).toMatchObject({ status: "processando", needsCheck: true, protocol: null, accessKey: chaveDeAcesso(calls[0]) });
    },
  );

  it("homologação simulada: CNPJ alfa do cliente não impede NFC-e sem destinatário", async () => {
    const { session, saleId } = await newSale();
    const document = "12ABC34501DE35";
    const [cliente] = await db.insert(schema.customers)
      .values({ companyId: session.companyId, name: "Cliente Teste", document }).returning();
    await db.update(schema.sales).set({ customerId: cliente.id }).where(eq(schema.sales.id, saleId));
    expect((await emit.loadFiscalSale(session.companyId, saleId))?.customer?.document).toBe(document);
    const doc = await emit.emitForSale(session, saleId, "nfce");
    expect(doc.status).toBe("autorizado");
    expect(doc.number).toBe(1);
    expect(calls).toHaveLength(1);
    const info = calls[0].NFe[0].infNFe;
    expect(info.ide.tpAmb).toBe(2);
    expect(info.emit.CNPJCPF).toBe(CONFIG.cnpj);
    expect(info).not.toHaveProperty("dest");
    expect(JSON.stringify(doc.payload)).not.toContain(document);
  });

  it("recusa CSOSN desconhecido e CNPJ alfa fora da simulação antes da reserva", async () => {
    const { session, saleId } = await newSale();
    const { cnpj, defaultCsosn } = CONFIG;
    try {
      for (const codigo of ["101", "201", "202", "203", "900"]) {
        CONFIG.defaultCsosn = codigo;
        await expect(emit.emitForSale(session, saleId, "nfce")).rejects.toThrow(/CSOSN/);
      }
      CONFIG.defaultCsosn = "500";
      CONFIG.cnpj = "12ABC34501DE35";
      await expect(emit.emitForSale(session, saleId, "nfce")).rejects.toThrow(/alfanumérico/);
      expect(await docs(saleId)).toHaveLength(0);
      expect(await db.select().from(schema.fiscalSequences).where(eq(schema.fiscalSequences.companyId, session.companyId))).toHaveLength(0);
      settings.environment = "simulacao";
      const doc = await emit.emitForSale(session, saleId, "nfce");
      expect(doc.accessKey?.slice(6, 20)).toBe(CONFIG.cnpj);
      expect(doc.number).toBe(1);
      expect(calls).toHaveLength(0);
    } finally {
      Object.assign(CONFIG, { cnpj, defaultCsosn });
    }
  });

  const codigos = ["102", "103", "300", "400", "500"];
  // Simula o conteúdo já entregue por uma versão anterior, sem usar o mapeamento em teste.
  it.each([...codigos, "500 no grupo 102"])("transmite somente a contingência original compatível: %s", async (caso) => {
    const { session, saleId } = await newSale();
    autorizacao = fail("connect ECONNREFUSED");
    const doc = await emit.emitForSale(session, saleId, "nfce");
    expect(doc.status).toBe("contingencia");
    const valido = caso !== "500 no grupo 102";
    const codigo = valido ? caso : "500";
    const grupo = caso === "500" ? "ICMSSN500" : "ICMSSN102";
    const { ide, emit: emitente } = calls.at(-1)!.NFe[0].infNFe;
    // Recorte sintético com os campos de chave e ICMS. O ensaio XSD cobre o XML completo.
    const xml = `<NFe><infNFe><ide>${Object.entries(ide).map(([k, v]) => `<${k}>${v}</${k}>`).join("")}</ide>` +
      `<emit><CNPJ>${emitente.CNPJCPF}</CNPJ></emit><det nItem="1"><imposto><ICMS><${grupo}>` +
      `<orig>0</orig><CSOSN>${codigo}</CSOSN></${grupo}></ICMS></imposto></det></infNFe></NFe>`;
    await db.update(schema.fiscalDocuments).set({ xml }).where(eq(schema.fiscalDocuments.id, doc.id));
    const enviados: Json[] = [];
    transmissao = async (p) => {
      enviados.push(p);
      return answer("100", "Autorizado", p, { nProt: "135260000000002" });
    };
    const clients = await import("@/server/fiscal/clients");
    const real = await vi.importActual<typeof clients>("@/server/fiscal/clients");
    const parser = vi.spyOn(clients, "contingencyPayloadFromXml").mockImplementation(real.contingencyPayloadFromXml);
    const resumo = await emit.transmitContingency(session, doc.id).finally(() => parser.mockRestore());
    expect(enviados).toHaveLength(valido ? 1 : 0);
    const [final] = await docs(saleId);
    expect(final.accessKey).toBe(doc.accessKey);
    if (!valido) {
      expect(final.status).toBe("contingencia");
      expect(final.xml).toBe(xml);
      return;
    }
    expect(resumo.authorized).toBe(1);
    const info = [enviados[0].NFe].flat()[0].infNFe;
    expect(String([info.det].flat()[0].imposto.ICMS[grupo].CSOSN)).toBe(codigo);
    expect(chaveDeAcesso(enviados[0])).toBe(doc.accessKey);
  });

  it.each(codigos)("reenvia o snapshot da incerta sem recalcular o CSOSN %s", async (codigo) => {
    const { session, saleId } = await newSale();
    autorizacao = fail("socket hang up");
    const doc = await emit.emitForSale(session, saleId, "nfce");
    const original = structuredClone(calls[0]);
    const grupo = codigo === "500" ? "ICMSSN500" : "ICMSSN102";
    original.NFe[0].infNFe.det[0].imposto.ICMS = { [grupo]: { orig: 0, CSOSN: Number(codigo) } };
    await db.update(schema.fiscalDocuments).set({ payload: { nfceJsonV1: JSON.stringify(original) } }).where(eq(schema.fiscalDocuments.id, doc.id));
    autorizacao = async (p) => answer("100", "Autorizado", p, { nProt: "135260000000555" });
    expect((await emit.retryUncertain(session, doc.id)).status).toBe("autorizado");
    expect(calls).toHaveLength(2);
    expect(JSON.stringify(calls[1])).toBe(JSON.stringify(original));
  });

  it("reenvia 500 original mesmo após mudança para 102 e bloqueia grupo legado incoerente", async () => {
    const { defaultCsosn } = CONFIG;
    try {
      for (const legado of [false, true]) {
        const { session, saleId } = await newSale();
        CONFIG.defaultCsosn = "500";
        autorizacao = fail("socket hang up");
        const doc = await emit.emitForSale(session, saleId, "nfce");
        const original = structuredClone(calls.at(-1)!);
        const imposto = original.NFe[0].infNFe.det[0].imposto;
        expect(imposto.ICMS).toEqual({ ICMSSN500: { orig: 0, CSOSN: 500 } });
        if (legado) {
          imposto.ICMS = { ICMSSN102: { orig: 0, CSOSN: 500 } };
          await db.update(schema.fiscalDocuments).set({ payload: { nfceJsonV1: JSON.stringify(original) } }).where(eq(schema.fiscalDocuments.id, doc.id));
        }
        CONFIG.defaultCsosn = "102";
        autorizacao = async (p) => answer("100", "Autorizado", p, { nProt: "135260000000555" });
        const antes = calls.length;
        const resultado = await emit.retryUncertain(session, doc.id);
        expect(resultado.needsCheck).toBe(legado);
        expect(calls.length).toBe(antes + (legado ? 0 : 1));
        if (!legado) expect(calls.at(-1)).toEqual(original);
      }
    } finally {
      CONFIG.defaultCsosn = defaultCsosn;
    }
  });

  it("preserva valores e ordem após mudança de cadastro, sem aceitar outra empresa", async () => {
    const { session, saleId } = await newSale();
    autorizacao = fail("socket hang up");
    const doc = await emit.emitForSale(session, saleId, "nfce");
    const original = CONFIG.street;
    try {
      CONFIG.street = "Outra rua";
      await expect(emit.retryUncertain({ companyId: randomUUID() }, doc.id)).rejects.toThrow();
      autorizacao = async (p) => answer("100", "Autorizado", p, { nProt: "135260000000555" });
      expect((await emit.retryUncertain(session, doc.id)).status).toBe("autorizado");
      expect(calls).toHaveLength(2);
      expect(JSON.stringify(calls[1])).toBe(JSON.stringify(calls[0]));
      expect(JSON.stringify(doc.payload)).not.toMatch(/certificado|password|csc|senha|token/i);
    } finally {
      CONFIG.street = original;
    }
  });

  it("legado não reenvia com a mesma chave e endereço alterado", async () => {
    const { session, saleId } = await newSale();
    autorizacao = fail("socket hang up");
    const doc = await emit.emitForSale(session, saleId, "nfce");
    const table = schema.fiscalDocuments;
    await db.update(table).set({ payload: calls[0] }).where(eq(table.id, doc.id));
    const original = CONFIG.street;
    try {
      CONFIG.street = "Outra rua";
      const retry = await emit.retryUncertain(session, doc.id);
      expect(calls).toHaveLength(1);
      expect(retry).toMatchObject({ status: "processando", needsCheck: true, accessKey: doc.accessKey });
      expect(retry.message).toContain("conteúdo");
    } finally {
      CONFIG.street = original;
    }
  });

  it("legado compatível reenvia sem inventar atributos", async () => {
    const { session, saleId } = await newSale();
    autorizacao = fail("socket hang up");
    const doc = await emit.emitForSale(session, saleId, "nfce");
    const table = schema.fiscalDocuments;
    await db.update(table).set({ payload: calls[0] }).where(eq(table.id, doc.id));
    await emit.retryUncertain(session, doc.id);
    expect(JSON.stringify(calls[1])).toBe(JSON.stringify(calls[0]));
  });

  it("não envia por outro CNPJ nem expõe a exceção do emissor", async () => {
    const { session, saleId } = await newSale();
    autorizacao = fail("socket hang up");
    const doc = await emit.emitForSale(session, saleId, "nfce");
    const original = CONFIG.cnpj;
    try {
      CONFIG.cnpj = "00000000000000";
      expect((await emit.retryUncertain(session, doc.id)).needsCheck).toBe(true);
      expect(calls).toHaveLength(1);
    } finally {
      CONFIG.cnpj = original;
    }
    autorizacao = fail("detalhe privado sintético");
    const result = await emit.retryUncertain(session, doc.id);
    expect(calls).toHaveLength(2);
    expect(result.message).not.toContain("privado");
  });

  it("resposta atrasada não libera a reserva seguinte", async () => {
    const { session, saleId } = await newSale();
    autorizacao = fail("socket hang up");
    const doc = await emit.emitForSale(session, saleId, "nfce");
    const started = Promise.withResolvers<void>();
    const release = Promise.withResolvers<void>();
    autorizacao = async (p) => {
      started.resolve();
      await release.promise;
      return answer("100", "Autorizado", p, { nProt: "135260000000123" });
    };
    const late = emit.retryUncertain(session, doc.id);
    await started.promise;
    const table = schema.fiscalDocuments;
    await db.update(table).set({ sendingUntil: new Date(0) }).where(eq(table.id, doc.id));
    const next = Promise.withResolvers<void>();
    const finish = Promise.withResolvers<void>();
    autorizacao = async (p) => {
      next.resolve();
      await finish.promise;
      return answer("100", "Autorizado", p, { nProt: "135260000000456" });
    };
    const current = emit.retryUncertain(session, doc.id);
    await next.promise;
    release.resolve();
    await expect(late).rejects.toThrow(/Outro envio/);
    const [during] = await docs(saleId);
    finish.resolve();
    await current;
    expect(during.sendingUntil).not.toBeNull();
    expect((await docs(saleId))[0].protocol).toBe("135260000000456");
  });

  it("403 não permite emitir outra nota sem conferência", async () => {
    const { session, saleId } = await newSale();
    autorizacao = fail("Request failed with status code 403");
    const doc = await emit.emitForSale(session, saleId, "nfce");
    expect(doc).toMatchObject({ status: "processando", needsCheck: true });
    expect((await emit.emitForSale(session, saleId, "nfce")).id).toBe(doc.id);
    expect(calls).toHaveLength(1);
  });

  it("tempo esgotado depois do envio prende o número até conferir e não emite outra nota", async () => {
    const { session, saleId } = await newSale();
    autorizacao = fail("timeout of 30000ms exceeded");
    const doc = await emit.emitForSale(session, saleId, "nfce");
    expect(doc).toMatchObject({ status: "processando", needsCheck: true });
    expect(doc.accessKey).toHaveLength(44);
    expect(calls).toHaveLength(1);
    // Nada de contingência com o mesmo número.
    expect(calls[0].NFe[0].infNFe.ide.tpEmis).toBe(1);
    const same = await emit.emitForSale(session, saleId, "nfce");
    expect(same.id).toBe(doc.id);
    expect(calls).toHaveLength(1);
  });

  it("autorização tardia: o reenvio com a mesma chave recebe duplicidade e exige conferência", async () => {
    const { session, saleId } = await newSale();
    autorizacao = fail("socket hang up");
    const doc = await emit.emitForSale(session, saleId, "nfce");
    autorizacao = async (p) => answer("204", "Rejeição: Duplicidade de NF-e [nProt:135260000000777]", p);
    const done = await emit.retryUncertain(session, doc.id);
    expect(done).toMatchObject({ status: "processando", needsCheck: true, protocol: null });
    expect(chaveDeAcesso(calls[1])).toBe(doc.accessKey);
  });

  it("resposta que não prova nada (704) mantém a nota a conferir", async () => {
    const { session, saleId } = await newSale();
    autorizacao = fail("ETIMEDOUT");
    const doc = await emit.emitForSale(session, saleId, "nfce");
    autorizacao = async (p) => answer("704", "Rejeição: NFC-e com Data-Hora de emissão atrasada", p);
    const after = await emit.retryUncertain(session, doc.id);
    expect(after).toMatchObject({ status: "processando", needsCheck: true });
    expect(after.message).toMatch(/704/);
  });

  it("reenvio simultâneo: só uma tela envia", async () => {
    const { session, saleId } = await newSale();
    autorizacao = fail("ECONNRESET");
    const doc = await emit.emitForSale(session, saleId, "nfce");
    let release!: () => void;
    const gate = new Promise<void>((r) => (release = r));
    autorizacao = async (p) => {
      await gate;
      return answer("100", "Autorizado", p, { nProt: "135260000000123" });
    };
    const first = emit.retryUncertain(session, doc.id);
    await new Promise((r) => setTimeout(r, 50));
    await expect(emit.retryUncertain(session, doc.id)).rejects.toThrow(/já está sendo enviada/);
    release();
    expect((await first).status).toBe("autorizado");
    expect(calls).toHaveLength(2);
  });

  it("cliente sem esperar: contingência com número novo e a nota incerta continua a conferir", async () => {
    const { session, saleId } = await newSale();
    autorizacao = fail("timeout of 30000ms exceeded");
    const doc = await emit.emitForSale(session, saleId, "nfce");
    const cont = await emit.contingencyWithNewNumber(session, doc.id);
    expect(cont.status).toBe("contingencia");
    expect(cont.number).toBe(doc.number + 1);
    expect(calls.at(-1)!.NFe[0].infNFe.ide.tpEmis).toBe(9);
    const [old] = await docs(saleId);
    expect(old).toMatchObject({ id: doc.id, status: "erro", needsCheck: true });
    // Repetir o pedido não cria uma terceira nota.
    await expect(emit.contingencyWithNewNumber(session, doc.id)).rejects.toThrow(/resolvida/);
    const [pending, replacement] = await docs(saleId);
    expect(pending).toMatchObject({ id: doc.id, needsCheck: true, accessKey: doc.accessKey });
    expect(replacement.number).not.toBe(pending.number);
  });

  it("conexão que nem abriu usa o mesmo número em contingência", async () => {
    const { session, saleId } = await newSale();
    autorizacao = fail("getaddrinfo EAI_AGAIN nfce.fazenda.sp.gov.br");
    const doc = await emit.emitForSale(session, saleId, "nfce");
    expect(doc.status).toBe("contingencia");
    expect(calls.map((c) => c.NFe[0].infNFe.ide.nNF)).toEqual([doc.number, doc.number]);
  });

  it("transmissão da contingência: duas telas ao mesmo tempo enviam uma vez; 204 exige conferência", async () => {
    const { session, saleId } = await newSale();
    autorizacao = fail("connect ECONNREFUSED 1.2.3.4:443");
    const doc = await emit.emitForSale(session, saleId, "nfce");
    let sent = 0;
    let release!: () => void;
    const gate = new Promise<void>((r) => (release = r));
    transmissao = async (p) => {
      sent++;
      await gate;
      return answer("204", "Rejeição: Duplicidade de NF-e [nProt:135260000000555]", p);
    };
    const a = emit.transmitContingency(session, doc.id);
    await new Promise((r) => setTimeout(r, 50));
    const b = await emit.transmitContingency(session, doc.id);
    expect(b).toEqual({ authorized: 0, stillPending: 1, rejected: 0 });
    release();
    expect(await a).toEqual({ authorized: 0, stillPending: 1, rejected: 0 });
    expect(sent).toBe(1);
    const [final] = await docs(saleId);
    expect(final).toMatchObject({ status: "contingencia", needsCheck: true, protocol: null });
  });

  describe("XML autorizado completo (nfeProc) no banco", () => {
    // Nota assinada sintética: o que importa aqui é qual XML cada caminho grava.
    const signed = (p: Json) =>
      `<NFe xmlns="http://www.portalfiscal.inf.br/nfe"><infNFe Id="NFe${chaveDeAcesso(p)}"><ide><tpAmb>2</tpAmb></ide></infNFe><Signature><DigestValue>abc=</DigestValue></Signature></NFe>`;
    const signedOffline = (p: Json) => signed(p).replace("</NFe>", `<!--${JSON.stringify(p)}--></NFe>`);
    const authorized = (p: Json, nProt: string): Json[] => {
      const [item] = answer("100", "Autorizado o uso da NF-e", p, { tpAmb: "2", verAplic: "SP_TESTE", dhRecbto: "2026-12-10T12:00:05-03:00", nProt, digVal: "abc=" });
      return [{ ...item, xmlAssinado: signed(p) }];
    };
    const expectProc = (doc: { xml: string | null; status: string }, p: Json, nProt: string) => {
      expect(doc.status).toBe("autorizado");
      expect(doc.xml).toContain(`<nfeProc versao="4.00" xmlns="http://www.portalfiscal.inf.br/nfe">${signed(p)}<protNFe`);
      expect(doc.xml).toContain(`<nProt>${nProt}</nProt>`);
    };

    it("na autorização direta", async () => {
      const { session, saleId } = await newSale();
      autorizacao = async (p) => authorized(p, "135260000000011");
      await emit.emitForSale(session, saleId, "nfce");
      expectProc((await docs(saleId))[0], calls[0], "135260000000011");
    });

    it("no reenvio da nota incerta", async () => {
      const { session, saleId } = await newSale();
      autorizacao = fail("timeout of 30000ms exceeded");
      const doc = await emit.emitForSale(session, saleId, "nfce");
      expect(doc.xml).toBeNull();
      autorizacao = async (p) => authorized(p, "135260000000012");
      await emit.retryUncertain(session, doc.id);
      expectProc((await docs(saleId))[0], calls.at(-1)!, "135260000000012");
    });

    it.each(["direta", "reenvio", "contingência"])("resumo divergente na %s: continua autorizada, com protocolo, e o XML fica marcado como incompleto", async (via) => {
      const { faltaProtocolo } = await import("@/lib/fiscal/xml-autorizado");
      const { session, saleId } = await newSale();
      offlineXml = signedOffline;
      const wrong: Handler = async (p) => {
        const [item] = authorized(p, "135260000000014");
        item.protNFe.infProt.digVal = "outro=";
        return [item];
      };
      if (via === "direta") {
        autorizacao = wrong;
        await emit.emitForSale(session, saleId, "nfce");
      } else if (via === "reenvio") {
        autorizacao = fail("timeout of 30000ms exceeded");
        const doc = await emit.emitForSale(session, saleId, "nfce");
        autorizacao = wrong;
        await emit.retryUncertain(session, doc.id);
      } else {
        const doc = await emit.emitForSale(session, saleId, "nfce", { offlineOnly: true });
        transmissao = wrong;
        await emit.transmitContingency(session, doc.id);
      }
      const [doc] = await docs(saleId);
      expect(doc).toMatchObject({ status: "autorizado", needsCheck: false, protocol: "135260000000014" });
      expect(doc.xml).toMatch(/^<NFe /);
      expect(faltaProtocolo(doc)).toBe(true);
    });

    const send = async (via: string, reply: Handler) => {
      const { session, saleId } = await newSale();
      if (via === "direta") {
        autorizacao = reply;
        await emit.emitForSale(session, saleId, "nfce");
      } else if (via === "reenvio") {
        autorizacao = fail("timeout of 30000ms exceeded");
        const doc = await emit.emitForSale(session, saleId, "nfce");
        autorizacao = reply;
        await emit.retryUncertain(session, doc.id);
      } else {
        const doc = await emit.emitForSale(session, saleId, "nfce", { offlineOnly: true });
        transmissao = reply;
        await emit.transmitContingency(session, doc.id);
      }
      return { session, saleId, doc: (await docs(saleId))[0] };
    };
    const VIAS = ["direta", "reenvio", "contingência"];

    it.each(VIAS)("resposta de outro ambiente na %s não autoriza: fica a conferir", async (via) => {
      const { doc } = await send(via, async (p) => {
        const [item] = authorized(p, "135260000000015");
        item.protNFe.infProt.tpAmb = "1";
        return [item];
      });
      expect(doc).toMatchObject({ status: via === "contingência" ? "contingencia" : "processando", needsCheck: true, protocol: null });
    });

    it.each(VIAS)("protocolo de 17 dígitos na %s autoriza", async (via) => {
      const { doc } = await send(via, async (p) => authorized(p, "13526000000000016"));
      expect(doc).toMatchObject({ status: "autorizado", needsCheck: false, protocol: "13526000000000016" });
    });

    it("contingência: o XML da resposta nunca troca o que foi assinado e entregue ao cliente", async () => {
      const { session, saleId } = await newSale();
      const before = await emit.emitForSale(session, saleId, "nfce", { offlineOnly: true });
      transmissao = async (p) => authorized(p, "135260000000017");
      await emit.transmitContingency(session, before.id);
      const [doc] = await docs(saleId);
      expect(doc).toMatchObject({ status: "autorizado", protocol: "135260000000017", xml: before.xml });
    });

    it("transmitir todas não reenvia contingência a conferir; a escolhida pela pessoa, sim", async () => {
      let sent = 0;
      const { session, doc } = await send("contingência", async (p) => {
        sent++;
        return answer("204", "Rejeição: Duplicidade de NF-e", p);
      });
      expect(doc.needsCheck).toBe(true);
      expect(await emit.transmitContingency(session)).toEqual({ authorized: 0, stillPending: 1, rejected: 0 });
      expect(sent).toBe(1);
      await emit.transmitContingency(session, doc.id);
      expect(sent).toBe(2);
    });

    it("na transmissão da contingência, que até lá guarda só a nota assinada", async () => {
      const { session, saleId } = await newSale();
      offlineXml = signedOffline;
      const doc = await emit.emitForSale(session, saleId, "nfce", { offlineOnly: true });
      expect(doc.status).toBe("contingencia");
      expect(doc.xml).not.toContain("nfeProc");
      transmissao = async (p) => authorized(p, "135260000000013");
      expect(await emit.transmitContingency(session, doc.id)).toMatchObject({ authorized: 1 });
      const [final] = await docs(saleId);
      expect(final.status).toBe("autorizado");
      expect(final.xml).toContain(`${doc.xml}<protNFe`);
      expect(final.xml).toContain("<nProt>135260000000013</nProt>");
    });
  });

  it("não transmite nota de outro ambiente", async () => {
    const { session, saleId } = await newSale();
    autorizacao = fail("ETIMEDOUT");
    const doc = await emit.emitForSale(session, saleId, "nfce");
    settings.environment = "producao";
    await expect(emit.retryUncertain(session, doc.id)).rejects.toThrow(/outro ambiente/);
    expect(calls).toHaveLength(1);
  });
});
