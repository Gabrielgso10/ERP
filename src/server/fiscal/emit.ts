import "server-only";
import { normalizeCnpj } from "@/lib/format";
import { CSOSN_NAO_SUPORTADO, grupoCsosn } from "@/lib/fiscal/csosn";
import { protocoloCancelamento, recusaCancelamento } from "@/lib/fiscal/cancelamento";
import { isDeepStrictEqual } from "node:util";
import { originalNfce, snapshotNfce } from "@/lib/fiscal/original";
import { evidenciaCancelamento } from "./comprovante-cancelamento";
import { PROTOCOLO_AUTORIZACAO, xmlAutorizado } from "@/lib/fiscal/xml-autorizado";
import { randomInt } from "node:crypto";
import { and, desc, eq, inArray, isNull, lt, or, sql } from "drizzle-orm";
import { db, schema } from "@/db";
import type { FiscalDocument, FiscalKind } from "@/db/schema";
import {
  chaveDeAcesso,
  classificarFalhaEnvio,
  contingencyRejection,
  erroDeComunicacao,
  montarDps,
  montarNfce,
  paraContingenciaOffline,
  resultadoReenvio,
  validarJustificativa,
  type Json,
} from "@/lib/fiscal/emissor";
import {
  fiscalProblems,
  itemsMissingNcm,
  qrCodeFromXml,
  saleToNfce,
  saleToNfse,
  type FiscalSale,
} from "@/lib/fiscal/venda";
import { getFiscalSettings, toFiscalConfig } from "./settings";
import { contingencyPayloadFromXml, nfceClient, nfseClient, OPENSSL_MISSING } from "./clients";

/** Erro que pode ser mostrado ao usuário. */
export class FiscalError extends Error {}

const d = schema.fiscalDocuments;

// O ensaio local de XML não homologa o ciclo completo (inclusive consulta e cancelamento).
function exigirCnpjCompativel(...documentos: (string | null | undefined)[]) {
  if (documentos.some((doc) => /[A-Z]/.test(normalizeCnpj(doc)))) {
    throw new FiscalError("CNPJ alfanumérico disponível somente em simulação. Envio bloqueado até validar o ciclo fiscal completo.");
  }
}

// Uma nota antiga pode ter CSOSN 500 dentro de ICMSSN102. Nunca corrigir ou reenviar esse conteúdo em silêncio.
function validarReenvio(payload: Json) {
  const notas = Array.isArray(payload.NFe) ? payload.NFe : [payload.NFe];
  const info = notas[0]?.infNFe;
  if (notas.length !== 1 || !info?.det) throw new FiscalError("Conteúdo da NFC-e incompleto.");
  exigirCnpjCompativel(info.emit?.CNPJCPF, info.emit?.CNPJ, info.dest?.CNPJCPF, info.dest?.CNPJ);
  const itens = Array.isArray(info.det) ? info.det : [info.det];
  if (!itens.length) throw new FiscalError("NFC-e sem itens.");
  for (const item of itens) {
    const icms = item?.imposto?.ICMS;
    const grupos = Object.keys(icms ?? {});
    const grupo = grupos[0];
    if (grupos.length !== 1 || grupoCsosn(String(icms[grupo]?.CSOSN)) !== grupo) {
      throw new FiscalError(CSOSN_NAO_SUPORTADO);
    }
  }
}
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
  opts: { offlineOnly?: boolean } = {},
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
  if (settings.environment !== "simulacao") {
    // A NFC-e só identifica consumidor por CPF fora da simulação. A DPS pode incluir o CNPJ do tomador.
    exigirCnpjCompativel(config.cnpj);
    if (kind === "nfse") exigirCnpjCompativel(sale.customer?.document);
  }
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
            codigoNumerico: codigoNumerico(),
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
        payload: kind === "nfce" && env !== "simulacao" ? snapshotNfce(payload) : payload,
        accessKey: kind === "nfce" ? chaveDeAcesso(payload) : null,
        // Quem cria a nota já reserva o envio dela.
        sendingUntil: env === "simulacao" ? null : sql`date_trunc('milliseconds', clock_timestamp()) + interval '2 minutes'`,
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

  const result = kind === "nfce" ? await sendNfce(settings, payload, opts) : await sendNfse(settings, payload);
  const [updated] = await db
    .update(d)
    .set({ ...result, sendingUntil: null })
    .where(ownsSend(doc))
    .returning();
  if (!updated) throw new FiscalError("Outro envio assumiu esta nota. Atualize a página para conferir o resultado.");
  return updated;
}

function codigoNumerico() {
  return String(randomInt(0, 1e8)).padStart(8, "0");
}

// O prazo retornado pelo PostgreSQL também identifica a reserva. Uma nova tentativa só
// começa após o vencimento e tem outro prazo. A precisão deve coincidir com Date (ms).
function ownsSend(doc: FiscalDocument) {
  if (!doc.sendingUntil) throw new FiscalError("Envio sem reserva.");
  return and(eq(d.companyId, doc.companyId), eq(d.id, doc.id), eq(d.status, doc.status), eq(d.sendingUntil, doc.sendingUntil));
}

/** Resposta 100 de outro ambiente não prova nada sobre esta nota. */
function confirmed(r: ReturnType<typeof readNfceResponse>, key: string | null, environment: FiscalDocument["environment"]) {
  const sameEnvironment = !r.tpAmb || r.tpAmb === (environment === "producao" ? "1" : "2");
  return r.cStat === "100" && !!key && r.accessKey === key && sameEnvironment && PROTOCOLO_AUTORIZACAO.test(String(r.protocol));
}

/** Reserva o envio de uma nota por 2 minutos. Devolve a nota só se ninguém mais estiver enviando. */
async function reserveSend(companyId: string, docId: string, status: FiscalDocument["status"], environment: FiscalDocument["environment"]) {
  const [doc] = await db
    .update(d)
    .set({ sendingUntil: sql`date_trunc('milliseconds', clock_timestamp()) + interval '2 minutes'` })
    .where(
      and(
        eq(d.companyId, companyId),
        eq(d.id, docId),
        eq(d.status, status),
        eq(d.environment, environment),
        or(isNull(d.sendingUntil), lt(d.sendingUntil, sql`now()`)),
      ),
    )
    .returning();
  return doc ?? null;
}

/** Erro de rede vira uma mensagem que o dono entende. */
function friendlySendError(err: unknown, who: string): string {
  const msg = (err as Error)?.message ?? String(err);
  if (/find openssl/i.test(msg)) return `Não foi possível ler o certificado: ${OPENSSL_MISSING}`;
  if (erroDeComunicacao(msg)) {
    return `Sem comunicação com ${who} (${msg}). Confira a internet do servidor e tente de novo.`;
  }
  return msg;
}

type SendResult = Partial<
  Pick<FiscalDocument, "status" | "accessKey" | "protocol" | "xml" | "qrCodeUrl" | "message" | "payload" | "needsCheck">
>;
type Settings = NonNullable<Awaited<ReturnType<typeof getFiscalSettings>>>;

/** Lê a resposta do NFeWizard: lista do lote [{ NFe, protNFe: { infProt }, xmlAssinado }]. */
function readNfceResponse(resp: unknown): SendResult & { cStat: string; motivo: string; tpAmb: string; prot: Json } {
  const item = (Array.isArray(resp) ? resp[0] : resp) as Json;
  const infProt = item?.protNFe?.infProt;
  const prot: Json = (Array.isArray(infProt) ? infProt[0] : infProt) ?? {};
  const cStat = String(prot.cStat ?? "");
  const xml: string | undefined = item?.xmlAssinado;
  const contingencia = cStat === "000" || prot.verAplic === "contingencia";
  return {
    cStat,
    motivo: String(prot.xMotivo ?? ""),
    tpAmb: String(prot.tpAmb ?? ""),
    prot,
    // 100 = autorizada; 000 = gerada em contingência off-line (falta transmitir); sem cStat = sem resposta fiscal
    status: cStat === "100" ? "autorizado" : contingencia ? "contingencia" : cStat ? "rejeitado" : "processando",
    needsCheck: !cStat,
    accessKey: prot.chNFe ?? null,
    protocol: contingencia ? null : (prot.nProt ?? null),
    // Autorizada: guarda com o protocolo. Contingência fica só assinada, que é o que se transmite depois.
    xml: xml && cStat === "100" ? xmlAutorizado(xml, prot) : (xml ?? null),
    qrCodeUrl: qrCodeFromXml(xml),
    message: prot.xMotivo ? `${cStat} - ${prot.xMotivo}` : "Sem resposta da SEFAZ",
  };
}

function uncertainNote(motivo: string) {
  return `Sem resposta conclusiva da SEFAZ (${motivo}). A nota pode ter sido autorizada: confira a chave na consulta pública ou use "Tentar de novo". Se o cliente não puder esperar, emita em contingência com outro número. Esta nota não pode ser refeita com o mesmo número.`.slice(
    0,
    1000,
  );
}

const CONTINGENCY_NOTE =
  "Emitida em contingência off-line: vale para o cliente e precisa ser transmitida à SEFAZ até o fim do próximo dia útil (Notas fiscais > Transmitir pendentes).";

async function sendNfce(settings: Settings, payload: Json, opts: { offlineOnly?: boolean } = {}): Promise<SendResult> {
  let client: Awaited<ReturnType<typeof nfceClient>>;
  try {
    client = await nfceClient(settings);
  } catch (err) {
    // Certificado ou configuração: nada saiu daqui.
    return { status: "erro", message: `Não enviada: ${friendlySendError(err, "a SEFAZ")}`.slice(0, 1000) };
  }
  // A biblioteca altera o objeto recebido; manda cópias para ter o original intacto.
  const copy = (p: Json) => JSON.parse(JSON.stringify(p)) as Json;
  let motivo = "emissão direta em contingência";
  if (!opts.offlineOnly) {
    try {
      const r = readNfceResponse(await client.NFCE_Autorizacao(copy(payload)));
      if (!r.cStat || r.cStat === "204" || r.cStat === "539" || (r.cStat === "100" && !confirmed(r, chaveDeAcesso(payload), settings.environment))) {
        let reason = "resposta sem código de situação";
        if (r.cStat === "100") reason = "100 sem chave, ambiente ou protocolo válido";
        else if (r.cStat) reason = resultadoReenvio(r.cStat, r.motivo).mensagem;
        return { status: "processando", needsCheck: true, message: uncertainNote(reason) };
      }
      return pick(r);
    } catch (err) {
      const msg = (err as Error)?.message ?? String(err);
      const falha = classificarFalhaEnvio(msg);
      if (falha === "incerta") {
        const reason = /status code 403\b/i.test(msg) ? "HTTP 403, verifique acesso e certificado" : "falha durante o envio";
        return { status: "processando", needsCheck: true, message: uncertainNote(reason) };
      }
      // A conexão nem abriu: o número não chegou à SEFAZ e pode sair em contingência.
      motivo = friendlySendError(err, "a SEFAZ");
    }
  }
  try {
    const offline = paraContingenciaOffline(payload, new Date());
    const result = readNfceResponse(await client.NFCE_Autorizacao(copy(offline)));
    if (result.status !== "contingencia") return { status: "erro", message: `${motivo} A contingência não foi gerada.`.slice(0, 1000) };
    return { ...pick(result), payload: offline, message: `${CONTINGENCY_NOTE} Motivo: ${motivo}`.slice(0, 1000) };
  } catch (err2) {
    return { status: "erro", message: `${motivo} A contingência também falhou: ${(err2 as Error).message}`.slice(0, 1000) };
  }
}

function pick(r: ReturnType<typeof readNfceResponse>): SendResult {
  const rest: SendResult & { cStat?: string; motivo?: string; tpAmb?: string; prot?: Json } = { ...r };
  delete rest.cStat;
  delete rest.motivo;
  delete rest.tpAmb;
  delete rest.prot;
  return rest;
}

/**
 * Reenvia, com a mesma chave e em emissão normal, uma NFC-e cujo envio ficou sem resposta.
 * Só 100 com chave e protocolo válidos confirma autorização. Qualquer outra resposta não prova nada
 * (por exemplo, 704 por atraso é checada antes da duplicidade), então a nota continua a conferir.
 */
export async function retryUncertain(session: { companyId: string }, docId: string) {
  const settings = await getFiscalSettings(session.companyId);
  if (!settings) throw new FiscalError("Configuração fiscal não encontrada.");
  const doc = await reserveSend(session.companyId, docId, "processando", settings.environment);
  if (!doc || !doc.needsCheck || doc.kind !== "nfce" || !doc.payload) {
    if (doc) await db.update(d).set({ sendingUntil: null }).where(ownsSend(doc));
    throw new FiscalError("Esta nota já está sendo enviada, já foi resolvida ou é de outro ambiente. Atualize a página.");
  }
  let update: SendResult;
  try {
    const payload = originalNfce(doc.payload) ?? await rebuildLegacyNfce(session.companyId, doc, settings);
    const info = payload.NFe?.[0]?.infNFe;
    validarReenvio(payload);
    const issuer = normalizeCnpj(toFiscalConfig(settings).cnpj);
    if (!issuer || info?.emit?.CNPJCPF !== issuer || !doc.accessKey || chaveDeAcesso(payload) !== doc.accessKey ||
        payload.NFe.length !== 1 || info.ide?.tpEmis !== 1 || info.ide.tpAmb !== (doc.environment === "producao" ? 1 : 2)) {
      throw new Error("Dados da emissão divergentes.");
    }
    const client = await nfceClient(settings);
    const r = readNfceResponse(await client.NFCE_Autorizacao(payload));
    const res = r.cStat ? resultadoReenvio(r.cStat, r.motivo) : null;
    update =
      res?.status === "autorizado" && confirmed(r, doc.accessKey, doc.environment)
        ? { ...pick(r), status: "autorizado", needsCheck: false, protocol: r.protocol ?? res.protocolo, message: res.mensagem }
        : { message: uncertainNote(r.cStat ? `${r.cStat} - autorização não confirmada para esta chave` : "resposta sem código de situação") };
  } catch {
    // Não gravar mensagens da biblioteca que possam trazer o conteúdo da nota ou credenciais.
    update = { message: uncertainNote("não foi possível confirmar o conteúdo original ou concluir o reenvio") };
  }
  const [updated] = await db
    .update(d)
    .set({ ...update, sendingUntil: null })
    .where(ownsSend(doc))
    .returning();
  if (!updated) throw new FiscalError("Outro envio assumiu esta nota. Atualize a página para conferir o resultado.");
  return updated;
}

// Legado: JSONB perdeu a ordem. Só usar a ordem do montador se TODOS os dados coincidirem.
async function rebuildLegacyNfce(companyId: string, doc: FiscalDocument, settings: Settings): Promise<Json> {
  const sale = await loadFiscalSale(companyId, doc.saleId);
  if (!settings || !sale) throw new Error("Venda ou configuração não encontrada.");
  const model = saleToNfce(sale, toFiscalConfig(settings));
  const nota = Array.isArray((doc.payload as Json)?.NFe) ? (doc.payload as Json).NFe[0] : (doc.payload as Json)?.NFe;
  const ide = nota?.infNFe?.ide;
  if (!model || !ide?.cNF || !ide?.dhEmi) throw new Error("Dados da nota original incompletos.");
  const rebuilt = montarNfce(model, {
    emitente: model.emitente,
    ambiente: doc.environment === "producao" ? "producao" : "homologacao",
    serie: doc.series,
    numero: doc.number,
    codigoNumerico: String(ide.cNF),
    dataEmissao: new Date(String(ide.dhEmi)),
  });
  if (!isDeepStrictEqual(JSON.parse(JSON.stringify(rebuilt)), doc.payload)) throw new Error("Conteúdo original divergente.");
  return rebuilt;
}

/**
 * A SEFAZ não respondeu e o cliente não pode esperar: a nota incerta sai da frente (continua a conferir)
 * e a venda ganha uma NFC-e em contingência com número novo.
 */
export async function contingencyWithNewNumber(session: { companyId: string; userId: string }, docId: string) {
  const [old] = await db
    .update(d)
    .set({
      status: "erro",
      sendingUntil: null,
      message:
        "Sem resposta da SEFAZ; a venda saiu em contingência com outro número. Confira esta chave na consulta pública: confira também a substituta com a gestão antes de qualquer cancelamento ou inutilização.",
    })
    .where(
      and(
        eq(d.companyId, session.companyId),
        eq(d.id, docId),
        eq(d.kind, "nfce"),
        eq(d.status, "processando"),
        eq(d.needsCheck, true),
        or(isNull(d.sendingUntil), lt(d.sendingUntil, sql`now()`)),
      ),
    )
    .returning();
  if (!old) throw new FiscalError("Esta nota já está sendo enviada ou já foi resolvida. Atualize a página.");
  return emitForSale(session, old.saleId, "nfce", { offlineOnly: true });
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
  for (const listed of pending) {
    // A conferir: só reenvia se a pessoa escolher esta nota, depois de consultar a chave.
    if (!docId && listed.needsCheck) {
      summary.stillPending++;
      continue;
    }
    // Duas telas transmitindo ao mesmo tempo: só uma reserva a nota; a outra a conta como pendente.
    const doc = await reserveSend(session.companyId, listed.id, "contingencia", settings.environment);
    if (!doc) {
      summary.stillPending++;
      continue;
    }
    let update: SendResult;
    try {
      // Reenvia o XML assinado (mesma chave). O JSON guardado não serve: o jsonb do Postgres
      // reordena as chaves e a ordem dos grupos importa no XML da NF-e.
      if (!doc.xml) throw new Error("Nota de contingência sem o XML assinado.");
      const payload = await contingencyPayloadFromXml(doc.xml);
      validarReenvio(payload);
      const r = readNfceResponse(await client.NFCE_TransmitirContingencia(payload));
      const res = r.cStat ? resultadoReenvio(r.cStat, r.motivo) : null;
      if (res?.status === "pendente" || (res?.status === "autorizado" && !confirmed(r, doc.accessKey, doc.environment))) {
        update = { needsCheck: true, message: res.status === "pendente" ? res.mensagem : "Confira a chave, o ambiente e o protocolo na consulta pública. Resposta 100 incompleta ou divergente." };
      } else if (!res) {
        update = { message: `${CONTINGENCY_NOTE} Última tentativa sem resposta conclusiva da SEFAZ.` };
      } else if (res.status === "autorizado") {
        update = {
          ...pick(r),
          needsCheck: false,
          status: "autorizado",
          protocol: r.protocol ?? res.protocolo,
          // Vale a nota que o cliente recebeu, não a que a biblioteca assinou de novo para transmitir.
          xml: xmlAutorizado(doc.xml, r.prot),
          qrCodeUrl: doc.qrCodeUrl ?? r.qrCodeUrl,
          message: `Autorizada depois da contingência. ${res.mensagem}`.trim().slice(0, 1000),
        };
      } else {
        update = {
          xml: doc.xml,
          qrCodeUrl: doc.qrCodeUrl,
          status: "rejeitado",
          // 539: o número já existe com outra chave na SEFAZ. Precisa de conferência humana.
          needsCheck: r.cStat === "539",
          message: r.cStat === "539" ? res.mensagem : contingencyRejection(`${r.cStat} - ${r.motivo}`),
        };
      }
    } catch (err) {
      // Exceção (rede, validação local, certificado) não é recusa da SEFAZ: a nota continua
      // em contingência, valendo para o cliente, e o motivo fica registrado para corrigir.
      const msg = (err as Error)?.message ?? String(err);
      update = {
        message: `${CONTINGENCY_NOTE} Última tentativa ${erroDeComunicacao(msg) ? "sem comunicação" : "com erro"}: ${msg}`.slice(0, 1000),
      };
    }
    const [saved] = await db
      .update(d)
      .set({ ...update, sendingUntil: null })
      .where(ownsSend(doc))
      .returning({ id: d.id });
    if (!saved) summary.stillPending++;
    else if (update.status === "autorizado") summary.authorized++;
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
export async function cancelDocument(
  session: { companyId: string; userId: string },
  docId: string,
  reason: string,
) {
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
  const scope = and(eq(d.companyId, session.companyId), eq(d.id, doc.id), eq(d.status, doc.status));
  const canceled = { status: "cancelado" as const, needsCheck: false, cancelReason: xJust, message: "Cancelada" };
  if (doc.status === "simulado" && doc.environment === "simulacao") {
    const [result] = await db.update(d).set({ ...canceled, canceledAt: new Date() }).where(scope).returning();
    if (!result) throw new FiscalError("Nota alterada. Atualize a página.");
    return result;
  }
  if (doc.status === "erro" && doc.needsCheck) {
    throw new FiscalError("Cancelamento por substituição indisponível. Confira as duas chaves com a gestão.");
  }
  if (doc.kind !== "nfce") throw new FiscalError("Cancelamento de NFS-e indisponível. Consulte o portal emissor.");
  if (doc.status !== "autorizado" || doc.needsCheck || doc.cancelEvent || doc.environment === "simulacao") {
    throw new FiscalError("Nota indisponível para cancelamento. Confira a situação fiscal antes de prosseguir.");
  }
  const settings = await getFiscalSettings(session.companyId);
  const { CODIGO_UF, dataHoraBrasilia, AMBIENTE } = await import("@/lib/fiscal/emissor");
  const issuer = normalizeCnpj(settings?.cnpj);
  const uf = CODIGO_UF[settings?.state?.toUpperCase() ?? ""];
  const key = doc.accessKey;
  if (!settings || settings.environment !== doc.environment || !issuer || !key || !/^\d{44}$/.test(key) ||
      key.slice(6, 20) !== issuer || key.slice(20, 22) !== "65" || key.slice(0, 2) !== String(uf) ||
      !doc.protocol || !/^[123]\d{14}(?:\d{2})?$/.test(doc.protocol)) {
    throw new FiscalError("Confira ambiente, emitente, chave e protocolo da NFC-e.");
  }
  const client = await nfceClient(settings).catch(() => {
    throw new FiscalError("Não foi possível preparar o emissor. Confira a configuração fiscal.");
  });
  const now = new Date();
  const request = { lote: now.getTime(), ambiente: AMBIENTE[doc.environment], chave: key };
  const attempt = { ...request, tipo: "110111", sequencia: 1, autor: session.userId, data: now.toISOString(), motivo: xJust };
  // Reserva persistente antes do efeito externo. Timeout ou interrupção não libera nova chamada.
  const pending = "Cancelamento sem confirmação. Consulte a chave e os eventos na SEFAZ antes de prosseguir.";
  const [reserved] = await db.update(d)
    // sending_until também segura a conferência manual enquanto o pedido estiver em voo.
    .set({ cancelEvent: attempt, needsCheck: true, message: pending, sendingUntil: sql`date_trunc('milliseconds', clock_timestamp()) + interval '2 minutes'` })
    .where(and(scope, eq(d.needsCheck, false), isNull(d.cancelEvent), or(isNull(d.sendingUntil), lt(d.sendingUntil, sql`now()`)), eq(d.accessKey, key),
      eq(d.environment, doc.environment), eq(d.protocol, doc.protocol)))
    .returning({ id: d.id });
  if (!reserved) throw new FiscalError("Nota alterada ou cancelamento já solicitado. Atualize a página.");

  let timer: ReturnType<typeof setTimeout> | undefined;
  let protocol: string | null;
  let evidencia: ReturnType<typeof evidenciaCancelamento> = {};
  // O pedido terminou (com resposta ou exceção)? Só o tempo esgotado deixa a reserva valendo até vencer.
  let settled = false;
  const unpend = async () => {
    if (settled) await db.update(d).set({ sendingUntil: null }).where(and(scope, eq(d.cancelEvent, attempt)));
  };
  try {
    const result = await Promise.race([
      client.NFCE_Cancelamento({
        idLote: request.lote,
        evento: [{
          cOrgao: uf, tpAmb: request.ambiente, CNPJ: issuer, chNFe: key, dhEvento: dataHoraBrasilia(now),
          tpEvento: attempt.tipo, nSeqEvento: attempt.sequencia, verEvento: "1.00",
          detEvento: { descEvento: "Cancelamento", nProt: doc.protocol, xJust },
        }],
      }),
      new Promise<null>((resolve) => { timer = setTimeout(() => resolve(null), 35000); }),
    ]).then((r) => {
      settled = r !== null;
      return r;
    }, (err) => {
      settled = true;
      throw err;
    });
    protocol = protocoloCancelamento(result, request);
    if (protocol) evidencia = evidenciaCancelamento(result?.troca, {
      lote: request.lote, uf, ambiente: request.ambiente, cnpj: issuer, chave: key, autorizacao: doc.protocol, protocolo: protocol, data: dataHoraBrasilia(now), motivo: xJust,
    });
    const refused = protocol ? null : recusaCancelamento(result, request);
    if (refused) {
      // Recusa explícita e identificada: a nota segue autorizada e a gestão pode agir de novo.
      const message = `Cancelamento recusado pela SEFAZ: ${refused.cStat}${refused.motivo ? ` - ${refused.motivo}` : ""}. A nota continua autorizada.`;
      const [released] = await db.update(d)
        .set({
          needsCheck: false,
          cancelEvent: null,
          sendingUntil: null,
          message,
          checkLog: sql`${d.checkLog} || ${JSON.stringify([{ ...attempt, resultado: "recusado", cStat: refused.cStat, motivo: refused.motivo }])}::jsonb`,
        })
        .where(and(scope, eq(d.needsCheck, true), eq(d.cancelEvent, attempt)))
        .returning();
      if (!released) throw new FiscalError(pending);
      throw new FiscalError(message);
    }
  } catch (err) {
    if (err instanceof FiscalError && !err.message.startsWith("Cancelamento sem confirmação")) throw err;
    await unpend();
    throw new FiscalError(pending);
  } finally {
    clearTimeout(timer);
  }
  if (!protocol || protocol === doc.protocol) {
    await unpend();
    throw new FiscalError(pending);
  }
  const [updated] = await db.update(d)
    .set({ ...canceled, sendingUntil: null, canceledAt: new Date(), cancelEvent: { ...attempt, protocolo: protocol, ...evidencia },
      message: `Cancelamento confirmado. Protocolo do evento: ${protocol}.` })
    .where(and(scope, eq(d.needsCheck, true), eq(d.cancelEvent, attempt)))
    .returning();
  if (!updated) throw new FiscalError(pending);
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

/**
 * Conferência manual pela gestão, para as notas a conferir enquanto o sistema não consulta a SEFAZ por
 * chave. Quem confere consultou a chave no portal oficial; o sistema exige protocolo quando o resultado
 * é positivo, justificativa sempre, espera mínima antes de "não consta" e guarda o registro (quem, quando,
 * o quê) em check_log. A decisão é do contribuinte; o sistema não deduz nada sozinho.
 */
export type ManualCheck =
  | { result: "autorizada"; protocol: string; justification: string }
  | { result: "cancelada"; protocol: string; justification: string }
  | { result: "nao_consta"; justification: string }
  | { result: "cancelamento_nao_registrado"; justification: string };

/** Minutos desde a emissão antes de aceitar "não consta": a consulta pública pode atrasar. */
export const MIN_MINUTES_NOT_FOUND = 30;
/**
 * Em produção a espera para "não consta" na nota incerta é de 24 horas: a ausência na consulta pública
 * logo depois do envio pode ser atraso, e liberar a venda para outra nota cedo demais arrisca duas notas
 * autorizadas. Enquanto isso, quem não pode esperar usa a contingência com outro número (procedimento do MOC).
 */
export const MIN_HOURS_NOT_FOUND_PRODUCTION = 24;

function notFoundWaitMinutes(doc: Pick<FiscalDocument, "environment">, result: ManualCheck["result"]) {
  return result === "nao_consta" && doc.environment === "producao" ? MIN_HOURS_NOT_FOUND_PRODUCTION * 60 : MIN_MINUTES_NOT_FOUND;
}

export function manualCheckOptions(doc: Pick<FiscalDocument, "status" | "needsCheck" | "cancelEvent" | "kind">): ManualCheck["result"][] {
  if (!doc.needsCheck || doc.kind !== "nfce") return [];
  if (doc.status === "autorizado" && doc.cancelEvent) return ["cancelada", "cancelamento_nao_registrado"];
  if (doc.status === "processando" || doc.status === "contingencia") return ["autorizada", "nao_consta"];
  if (doc.status === "erro") return ["cancelada", "nao_consta"];
  if (doc.status === "rejeitado") return ["nao_consta"];
  return [];
}

export async function recordManualCheck(session: { companyId: string; userId: string; name?: string }, docId: string, input: ManualCheck) {
  const justification = input.justification.trim();
  if (justification.length < 15 || justification.length > 500) {
    throw new FiscalError("Escreva a justificativa da conferência (15 a 500 caracteres), com a data e onde consultou.");
  }
  const [doc] = await db.select().from(d).where(and(eq(d.companyId, session.companyId), eq(d.id, docId))).limit(1);
  if (!doc) throw new FiscalError("Nota não encontrada.");
  if (!manualCheckOptions(doc).includes(input.result)) throw new FiscalError("Este resultado não vale para a situação atual da nota. Atualize a página.");
  const protocol = "protocol" in input ? input.protocol.replace(/\D/g, "") : null;
  if (protocol !== null && !/^[123]\d{14}(?:\d{2})?$/.test(protocol)) throw new FiscalError("Informe o protocolo de 15 ou 17 dígitos que aparece na consulta pública.");
  if (protocol && protocol === doc.protocol && input.result === "cancelada") {
    throw new FiscalError("O protocolo do cancelamento é diferente do protocolo da autorização.");
  }
  // Ausência pontual na consulta não prova nada: espera mínima desde a emissão ou desde o pedido de cancelamento.
  const since =
    input.result === "nao_consta"
      ? doc.createdAt.getTime()
      : input.result === "cancelamento_nao_registrado"
        ? Date.parse(String((doc.cancelEvent as { data?: string } | null)?.data ?? "")) || Date.now()
        : null;
  const wait = notFoundWaitMinutes(doc, input.result);
  if (since !== null && Date.now() - since < wait * 60_000) {
    throw new FiscalError(
      `Aguarde ${wait >= 60 ? `${wait / 60} horas` : `${wait} minutos`} desde ${input.result === "nao_consta" ? "a emissão" : "o pedido de cancelamento"} antes de registrar que não consta.`,
    );
  }

  const entry = {
    tipo: "conferencia_manual",
    oficial: false,
    resultado: input.result,
    protocolo: protocol,
    justificativa: justification,
    autor: session.userId,
    nome: session.name ?? null,
    data: new Date().toISOString(),
    situacaoAnterior: doc.status,
  };
  const where = (s: FiscalDocument["status"]) =>
    and(eq(d.companyId, session.companyId), eq(d.id, doc.id), eq(d.status, s), eq(d.needsCheck, true), or(isNull(d.sendingUntil), lt(d.sendingUntil, sql`now()`)));
  // Deixa claro na nota que é registro humano da consulta pública, não confirmação oficial recebida pelo sistema.
  const by = `conferência manual (não é confirmação oficial recebida pelo sistema) em ${new Date().toLocaleString("pt-BR", { timeZone: "America/Sao_Paulo" })}`;
  let set: Partial<FiscalDocument>;
  if (input.result === "autorizada") {
    set = {
      status: "autorizado",
      needsCheck: false,
      protocol,
      message: `Autorizada conforme ${by} (protocolo ${protocol}). O XML autorizado não veio pelo sistema: guarde o da consulta pública.`,
    };
  } else if (input.result === "cancelada") {
    set = {
      status: "cancelado",
      needsCheck: false,
      canceledAt: new Date(),
      cancelReason: justification,
      message: `Cancelada conforme ${by} (protocolo do evento ${protocol}).`,
    };
  } else if (input.result === "cancelamento_nao_registrado") {
    set = { needsCheck: false, cancelEvent: null, message: `Cancelamento não consta na SEFAZ (${by}). A nota continua autorizada.` };
  } else {
    // Não consta: a nota sai da conferência. Número de nota normal fica para inutilizar; contingência volta a transmitir.
    set =
      doc.status === "contingencia"
        ? { needsCheck: false, message: `Não consta na SEFAZ (${by}). Transmita a contingência de novo.` }
        : {
            status: doc.status === "processando" ? "erro" : doc.status,
            needsCheck: false,
            message: `Não consta na SEFAZ (${by}). O número ${doc.number} da série ${doc.series} fica pendente de inutilização.`,
          };
  }
  const [updated] = await db
    .update(d)
    .set({ ...set, checkLog: sql`${d.checkLog} || ${JSON.stringify([entry])}::jsonb` })
    .where(where(doc.status))
    .returning();
  if (!updated) throw new FiscalError("A nota mudou ou está sendo enviada agora. Atualize a página.");
  return updated;
}
