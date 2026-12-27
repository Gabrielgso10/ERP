import "server-only";
import { randomInt } from "node:crypto";
import { and, desc, eq, inArray, sql } from "drizzle-orm";
import { db, schema } from "@/db";
import type { FiscalDocument, FiscalKind } from "@/db/schema";
import { erroDeComunicacao, montarDps, montarNfce, paraContingenciaOffline, validarJustificativa, type Json } from "@/lib/fiscal/emissor";
import {
  fiscalProblems,
  itemsMissingNcm,
  qrCodeFromXml,
  saleToNfce,
  saleToNfse,
  type FiscalSale,
} from "@/lib/fiscal/venda";
import { getFiscalSettings, toFiscalConfig } from "./settings";
import { contingencyPayloadFromXml, nfceClient, nfseClient } from "./clients";

/** Erro que pode ser mostrado ao usuário. */
export class FiscalError extends Error {}

const d = schema.fiscalDocuments;
const ACTIVE = ["simulado", "processando", "autorizado", "contingencia"] as const;

export async function listSaleDocuments(companyId: string, saleId: string) {
  return db
    .select()
    .from(d)
    .where(and(eq(d.companyId, companyId), eq(d.saleId, saleId)))
    .orderBy(desc(d.createdAt));
}

/** Monta a venda no formato das regras fiscais (com NCM/CFOP dos produtos e código dos serviços). */
export async function loadFiscalSale(companyId: string, saleId: string): Promise<(FiscalSale & { status: string }) | null> {
  const [sale] = await db
    .select()
    .from(schema.sales)
    .where(and(eq(schema.sales.companyId, companyId), eq(schema.sales.id, saleId)))
    .limit(1);
  if (!sale) return null;
  const [items, payments, customer] = await Promise.all([
    db
      .select({
        kind: schema.saleItems.kind,
        productId: schema.saleItems.productId,
        serviceId: schema.saleItems.serviceId,
        description: schema.saleItems.description,
        unit: schema.saleItems.unit,
        quantity: schema.saleItems.quantity,
        unitPriceCents: schema.saleItems.unitPriceCents,
        totalCents: schema.saleItems.totalCents,
        sku: schema.products.sku,
        ncm: schema.products.ncm,
        cfop: schema.products.cfop,
        csosn: schema.products.csosn,
        serviceCode: schema.services.serviceCode,
      })
      .from(schema.saleItems)
      .leftJoin(schema.products, eq(schema.products.id, schema.saleItems.productId))
      .leftJoin(schema.services, eq(schema.services.id, schema.saleItems.serviceId))
      .where(eq(schema.saleItems.saleId, saleId)),
    db.select().from(schema.salePayments).where(eq(schema.salePayments.saleId, saleId)),
    sale.customerId
      ? db
          .select({ name: schema.customers.name, document: schema.customers.document, email: schema.customers.email })
          .from(schema.customers)
          .where(eq(schema.customers.id, sale.customerId))
          .then((r) => r[0] ?? null)
      : Promise.resolve(null),
  ]);
  return {
    id: sale.id,
    number: sale.number,
    status: sale.status,
    createdAt: sale.createdAt,
    discountCents: sale.discountCents,
    totalCents: sale.totalCents,
    changeCents: sale.changeCents,
    customer,
    payments: payments.map((p) => ({ method: p.method, amountCents: p.amountCents })),
    items: items.map((i) => ({
      kind: i.kind,
      code: i.sku || (i.productId ?? i.serviceId ?? "ITEM").slice(0, 8).toUpperCase(),
      description: i.description,
      unit: i.unit,
      quantity: i.quantity,
      unitPriceCents: i.unitPriceCents,
      totalCents: i.totalCents,
      ncm: i.ncm,
      cfop: i.cfop,
      csosn: i.csosn,
      serviceCode: i.serviceCode,
    })),
  };
}

async function nextNumber(companyId: string, kind: FiscalKind, series: string, environment: FiscalDocument["environment"]) {
  const [row] = await db
    .insert(schema.fiscalSequences)
    .values({ companyId, kind, series, environment, lastNumber: 1 })
    .onConflictDoUpdate({
      target: [
        schema.fiscalSequences.companyId,
        schema.fiscalSequences.kind,
        schema.fiscalSequences.series,
        schema.fiscalSequences.environment,
      ],
      set: { lastNumber: sql`${schema.fiscalSequences.lastNumber} + 1` },
    })
    .returning({ n: schema.fiscalSequences.lastNumber });
  return row.n;
}

function isUniqueViolation(err: unknown) {
  return typeof err === "object" && err !== null && (err as { code?: string }).code === "23505";
}

/**
 * Emite a nota de uma venda (NFC-e dos produtos ou NFS-e dos serviços).
 * Idempotente: se já existe nota válida (simulada, processando ou autorizada), devolve ela.
 * Em simulação, monta e valida a nota sem enviar nada.
 */
export async function emitForSale(
  session: { companyId: string; userId: string },
  saleId: string,
  kind: FiscalKind,
): Promise<FiscalDocument> {
  const { companyId } = session;
  const settings = await getFiscalSettings(companyId);
  if (!settings) throw new FiscalError("Configure a nota fiscal em Configurações > Nota fiscal.");
  if (kind === "nfce" && !settings.nfceEnabled) throw new FiscalError("NFC-e está desligada nas configurações.");
  if (kind === "nfse" && !settings.nfseEnabled) throw new FiscalError("NFS-e está desligada nas configurações.");

  const sale = await loadFiscalSale(companyId, saleId);
  if (!sale) throw new FiscalError("Venda não encontrada.");
  if (sale.status === "canceled") throw new FiscalError("Venda cancelada não emite nota.");

  const [existing] = await db
    .select()
    .from(d)
    .where(and(eq(d.saleId, saleId), eq(d.kind, kind), inArray(d.status, [...ACTIVE])))
    .limit(1);
  if (existing) return existing;

  const config = toFiscalConfig(settings);
  const problems = fiscalProblems(config, kind);
  if (problems.length) throw new FiscalError(`Para emitir, complete em Configurações > Nota fiscal: ${problems.join(", ")}.`);

  let model;
  try {
    model = kind === "nfce" ? saleToNfce(sale, config) : saleToNfse(sale, config);
  } catch (err) {
    throw new FiscalError((err as Error).message);
  }
  if (!model) throw new FiscalError(kind === "nfce" ? "Esta venda não tem produtos." : "Esta venda não tem serviços.");
  if (kind === "nfce") {
    const missing = itemsMissingNcm(sale, config);
    if (missing.length) throw new FiscalError(`Informe o NCM (8 dígitos) no cadastro de: ${missing.join(", ")}.`);
  }

  const env = settings.environment;
  const series = kind === "nfce" ? settings.nfceSeries : settings.dpsSeries;
  const number = await nextNumber(companyId, kind, series, env);
  const ambiente = env === "producao" ? "producao" : "homologacao";
  const emitente = model.emitente;
  let payload: Json;
  try {
    payload =
      kind === "nfce"
        ? montarNfce(model as ReturnType<typeof saleToNfce> & object, {
            emitente,
            ambiente,
            serie: series,
            numero: number,
            codigoNumerico: String(randomInt(0, 1e8)).padStart(8, "0"),
            dataEmissao: new Date(),
          })
        : montarDps(model as ReturnType<typeof saleToNfse> & object, {
            emitente,
            ambiente,
            serie: series,
            numero: number,
            dataEmissao: new Date(),
          });
  } catch (err) {
    throw new FiscalError((err as Error).message);
  }

  const totalCents =
    kind === "nfce"
      ? (model as NonNullable<ReturnType<typeof saleToNfce>>).itens.reduce(
          (s, i) => s + Math.round(i.quantidade * i.valorUnitarioCentavos),
          0,
        ) - ((model as NonNullable<ReturnType<typeof saleToNfce>>).descontoCentavos ?? 0)
      : (model as NonNullable<ReturnType<typeof saleToNfse>>).valorCentavos;

  let doc: FiscalDocument;
  try {
    [doc] = await db
      .insert(d)
      .values({
        companyId,
        saleId,
        kind,
        environment: env,
        status: env === "simulacao" ? "simulado" : "processando",
        series,
        number,
        totalCents,
        payload,
        userId: session.userId,
        message:
          env === "simulacao"
            ? "Simulação: a nota foi montada e conferida, mas nada foi enviado. Troque para homologação quando tiver o certificado."
            : "Enviando...",
      })
      .returning();
  } catch (err) {
    if (isUniqueViolation(err)) {
      const [again] = await db
        .select()
        .from(d)
        .where(and(eq(d.saleId, saleId), eq(d.kind, kind), inArray(d.status, [...ACTIVE])))
        .limit(1);
      if (again) return again;
    }
    throw err;
  }
  if (env === "simulacao") return doc;

  const result = kind === "nfce" ? await sendNfce(settings, payload) : await sendNfse(settings, payload);
  const [updated] = await db.update(d).set(result).where(eq(d.id, doc.id)).returning();
  return updated;
}

/** Erro de rede vira uma mensagem que o dono entende. */
function friendlySendError(err: unknown, who: string): string {
  const msg = (err as Error)?.message ?? String(err);
  if (erroDeComunicacao(msg)) {
    return `Sem comunicação com ${who} (${msg}). Confira a internet do servidor e tente de novo.`;
  }
  return msg;
}

type SendResult = Partial<Pick<FiscalDocument, "status" | "accessKey" | "protocol" | "xml" | "qrCodeUrl" | "message" | "payload">>;
type Settings = NonNullable<Awaited<ReturnType<typeof getFiscalSettings>>>;

/** Lê a resposta do NFeWizard: lista do lote [{ NFe, protNFe: { infProt }, xmlAssinado }]. */
function readNfceResponse(resp: unknown): SendResult {
  const item = (Array.isArray(resp) ? resp[0] : resp) as Json;
  const infProt = item?.protNFe?.infProt;
  const prot: Json = (Array.isArray(infProt) ? infProt[0] : infProt) ?? {};
  const cStat = String(prot.cStat ?? "");
  const xml: string | undefined = item?.xmlAssinado;
  const contingencia = cStat === "000" || prot.verAplic === "contingencia";
  return {
    // 100 = autorizada; 000 = gerada em contingência off-line (falta transmitir)
    status: cStat === "100" ? "autorizado" : contingencia ? "contingencia" : "rejeitado",
    accessKey: prot.chNFe ?? null,
    protocol: contingencia ? null : (prot.nProt ?? null),
    xml: xml ?? null,
    qrCodeUrl: qrCodeFromXml(xml),
    message: prot.xMotivo ? `${cStat} - ${prot.xMotivo}` : "Sem resposta da SEFAZ",
  };
}

const CONTINGENCY_NOTE =
  "Emitida em contingência off-line: vale para o cliente e precisa ser transmitida à SEFAZ até o fim do próximo dia útil (Notas fiscais > Transmitir pendentes).";

async function sendNfce(settings: Settings, payload: Json): Promise<SendResult> {
  let client: Awaited<ReturnType<typeof nfceClient>>;
  try {
    client = await nfceClient(settings);
  } catch (err) {
    return { status: "rejeitado", message: friendlySendError(err, "a SEFAZ").slice(0, 1000) };
  }
  // A biblioteca altera o objeto recebido; manda uma cópia para ter o original intacto na contingência.
  const copy = () => JSON.parse(JSON.stringify(payload)) as Json;
  try {
    return readNfceResponse(await client.NFCE_Autorizacao(copy()));
  } catch (err) {
    const msg = (err as Error)?.message ?? String(err);
    if (!erroDeComunicacao(msg)) return { status: "rejeitado", message: msg.slice(0, 1000) };
    // SEFAZ fora do ar ou sem internet: a venda não pode esperar. Emite em contingência off-line
    // (tpEmis 9), com a mesma numeração, e transmite depois.
    try {
      const offline = paraContingenciaOffline(payload, new Date());
      const result = readNfceResponse(await client.NFCE_Autorizacao(JSON.parse(JSON.stringify(offline))));
      if (result.status !== "contingencia") return { status: "rejeitado", message: friendlySendError(err, "a SEFAZ").slice(0, 1000) };
      return { ...result, payload: offline, message: `${CONTINGENCY_NOTE} Motivo: ${friendlySendError(err, "a SEFAZ")}`.slice(0, 1000) };
    } catch (err2) {
      return {
        status: "rejeitado",
        message: `${friendlySendError(err, "a SEFAZ")} A contingência também falhou: ${(err2 as Error).message}`.slice(0, 1000),
      };
    }
  }
}

/**
 * Transmite as NFC-e emitidas em contingência (todas da empresa, ou só uma).
 * Sem comunicação, a nota continua pendente; autorizada, ganha protocolo; recusada, fica rejeitada com o motivo.
 */
export async function transmitContingency(session: { companyId: string }, docId?: string) {
  const settings = await getFiscalSettings(session.companyId);
  if (!settings) throw new FiscalError("Configuração fiscal não encontrada.");
  const pending = await db
    .select()
    .from(d)
    .where(and(eq(d.companyId, session.companyId), eq(d.status, "contingencia"), docId ? eq(d.id, docId) : undefined))
    .orderBy(d.createdAt)
    .limit(50);
  const summary = { authorized: 0, stillPending: 0, rejected: 0 };
  if (!pending.length) return summary;
  let client: Awaited<ReturnType<typeof nfceClient>>;
  try {
    client = await nfceClient(settings);
  } catch (err) {
    throw new FiscalError(friendlySendError(err, "a SEFAZ"));
  }
  for (const doc of pending) {
    let update: SendResult;
    try {
      // Reenvia o XML assinado (mesma chave). O JSON guardado não serve: o jsonb do Postgres
      // reordena as chaves e a ordem dos grupos importa no XML da NF-e.
      if (!doc.xml) throw new Error("Nota de contingência sem o XML assinado.");
      const r = readNfceResponse(await client.NFCE_TransmitirContingencia(await contingencyPayloadFromXml(doc.xml)));
      update =
        r.status === "autorizado"
          ? { ...r, message: `Autorizada depois da contingência. ${r.message ?? ""}`.trim() }
          : { ...r, xml: doc.xml, qrCodeUrl: doc.qrCodeUrl, status: "rejeitado", message: `Recusada na transmissão da contingência: ${r.message}. Corrija e emita de novo.` };
    } catch (err) {
      // Exceção (rede, validação local, certificado) não é recusa da SEFAZ: a nota continua
      // em contingência, valendo para o cliente, e o motivo fica registrado para corrigir.
      const msg = (err as Error)?.message ?? String(err);
      update = {
        message: `${CONTINGENCY_NOTE} Última tentativa ${erroDeComunicacao(msg) ? "sem comunicação" : "com erro"}: ${msg}`.slice(0, 1000),
      };
    }
    await db.update(d).set(update).where(eq(d.id, doc.id));
    if (update.status === "autorizado") summary.authorized++;
    else if (update.status === "rejeitado") summary.rejected++;
    else summary.stillPending++;
  }
  return summary;
}

async function sendNfse(settings: NonNullable<Awaited<ReturnType<typeof getFiscalSettings>>>, payload: Json): Promise<SendResult> {
  try {
    const client = await nfseClient(settings);
    const resp = await client.Autorizacao(payload);
    const chave = resp.response?.chaveAcesso as string | undefined;
    return {
      status: chave ? "autorizado" : "rejeitado",
      accessKey: chave ?? null,
      xml: typeof resp.response?.nfseXml === "string" ? resp.response.nfseXml : null,
      message: chave ? "Autorizada" : "Sem chave de acesso na resposta",
    };
  } catch (err) {
    const det = (err as Json)?.nfseErrorDetail;
    return {
      status: "rejeitado",
      message: (det ? `${det.codigo}: ${det.descricao ?? ""} ${det.complemento ?? ""}` : friendlySendError(err, "o emissor nacional da NFS-e"))
        .trim()
        .slice(0, 1000),
    };
  }
}

/** Cancela a nota (na SEFAZ/Sefin quando é de verdade). */
export async function cancelDocument(session: { companyId: string; userId: string }, docId: string, reason: string) {
  let xJust: string;
  try {
    xJust = validarJustificativa(reason);
  } catch (err) {
    throw new FiscalError((err as Error).message);
  }
  const [doc] = await db
    .select()
    .from(d)
    .where(and(eq(d.companyId, session.companyId), eq(d.id, docId)))
    .limit(1);
  if (!doc) throw new FiscalError("Nota não encontrada.");
  if (doc.status !== "autorizado" && doc.status !== "simulado") {
    throw new FiscalError("Só dá para cancelar nota autorizada (ou simulada).");
  }

  if (doc.status === "autorizado") {
    const settings = await getFiscalSettings(session.companyId);
    if (!settings) throw new FiscalError("Configuração fiscal não encontrada.");
    if (!doc.accessKey) throw new FiscalError("Nota sem chave de acesso.");
    try {
      if (doc.kind === "nfce") {
        if (!doc.protocol) throw new Error("Nota sem protocolo de autorização.");
        const { CODIGO_UF, dataHoraBrasilia, AMBIENTE } = await import("@/lib/fiscal/emissor");
        const client = await nfceClient(settings);
        await client.NFCE_Cancelamento({
          idLote: Date.now(),
          evento: [
            {
              cOrgao: CODIGO_UF[(settings.state ?? "").toUpperCase()],
              tpAmb: AMBIENTE[doc.environment === "producao" ? "producao" : "homologacao"],
              CNPJ: (settings.cnpj ?? "").replace(/\D/g, ""),
              chNFe: doc.accessKey,
              dhEvento: dataHoraBrasilia(new Date()),
              tpEvento: "110111",
              nSeqEvento: 1,
              verEvento: "1.00",
              detEvento: { descEvento: "Cancelamento", nProt: doc.protocol, xJust },
            },
          ],
        });
      } else {
        const { dataHoraBrasilia, AMBIENTE } = await import("@/lib/fiscal/emissor");
        const client = await nfseClient(settings);
        await client.RegistrarEvento({
          chaveAcesso: doc.accessKey,
          pedRegEvento: {
            infPedReg: {
              tpAmb: AMBIENTE[doc.environment === "producao" ? "producao" : "homologacao"],
              verAplic: "ERP 1.0",
              dhEvento: dataHoraBrasilia(new Date()),
              chNFSe: doc.accessKey,
              e101101: { xDesc: "Cancelamento de NFS-e", cMotivo: 9, xMotivo: xJust },
            },
          },
        });
      }
    } catch (err) {
      throw new FiscalError(`O cancelamento foi recusado: ${(err as Error).message}`);
    }
  }

  const [updated] = await db
    .update(d)
    .set({ status: "cancelado", canceledAt: new Date(), cancelReason: xJust, message: "Cancelada" })
    .where(eq(d.id, doc.id))
    .returning();
  return updated;
}

/** Emissão automática ao finalizar no PDV (se ligada). Erros não travam a venda: ficam na nota. */
export async function autoEmitForSale(session: { companyId: string; userId: string }, saleId: string) {
  const settings = await getFiscalSettings(session.companyId);
  if (!settings?.autoEmit) return [];
  const out: { kind: FiscalKind; ok: boolean; message: string }[] = [];
  const sale = await loadFiscalSale(session.companyId, saleId);
  if (!sale) return out;
  const kinds: FiscalKind[] = [];
  if (settings.nfceEnabled && sale.items.some((i) => i.kind === "product")) kinds.push("nfce");
  if (settings.nfseEnabled && sale.items.some((i) => i.kind === "service")) kinds.push("nfse");
  for (const kind of kinds) {
    try {
      const doc = await emitForSale(session, saleId, kind);
      out.push({ kind, ok: doc.status !== "rejeitado" && doc.status !== "erro", message: doc.message ?? "" });
    } catch (err) {
      out.push({ kind, ok: false, message: err instanceof FiscalError ? err.message : "Erro ao emitir a nota." });
      if (!(err instanceof FiscalError)) console.error(err);
    }
  }
  return out;
}
