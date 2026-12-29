import "server-only";
import { and, asc, eq, gte, inArray, isNotNull, lt, lte, sql } from "drizzle-orm";
import { db, schema } from "@/db";
import { fileSlug, monthLabel, splitActivities, type AccountantMonth } from "@/lib/accountant";
import { FISCAL_STATUS_LABELS } from "@/lib/fiscal/venda";
import { estadoCancelamento, xmlDoCancelamento } from "@/server/fiscal/comprovante-cancelamento";
import { faltaProtocolo } from "@/lib/fiscal/xml-autorizado";
import { formatDate, sumBy } from "@/lib/finance";
import { dayRange, formatDateTime, formatDocument, formatMoney, todayISO } from "@/lib/format";
import { paymentLabel } from "@/lib/sales";
import { buildXlsx, cell, type Cell, type Sheet } from "@/lib/xlsx";
import { buildZip } from "@/lib/zip";
import { getFiscalSettings } from "./fiscal/settings";
import { revenueByPayment } from "./reports";

/**
 * Arquivo mensal para o contador: receita por competência (dia da venda, também na venda a prazo),
 * separada em mercadoria e serviço, com e sem nota, e os XMLs das notas do mês.
 */

const s = schema.sales;
const it = schema.saleItems;
const d = schema.fiscalDocuments;

const cancelFile = (key: string) => `xml/canceladas/${key}-cancelamento.xml`;
/** Situações em que a nota existe para o fisco e o XML vai no pacote. */
const XML_FOLDER: Record<string, string> = { autorizado: "", contingencia: "contingencia", cancelado: "canceladas" };
const KIND_LABEL = { nfce: "NFC-e", nfse: "NFS-e" } as const;

type Activity = { totalCents: number; withNoteCents: number; withoutNoteCents: number };
export type AccountantData = Awaited<ReturnType<typeof loadAccountantMonth>>;

const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

export async function loadAccountantMonth(companyId: string, period: AccountantMonth, opts: { receivables: boolean }) {
  const start = dayRange(period.from)!.from;
  const end = dayRange(period.to)!.to;
  const inMonth = and(eq(s.companyId, companyId), gte(s.createdAt, start), lt(s.createdAt, end));
  const e = schema.financeEntries;

  const [[company], settings, sales, items, payments, saleDocs, monthDocs, lateDocs, payTotals, receivables] = await Promise.all([
    db.select().from(schema.companies).where(eq(schema.companies.id, companyId)).limit(1),
    getFiscalSettings(companyId),
    db
      .select({
        id: s.id, number: s.number, createdAt: s.createdAt, status: s.status, subtotalCents: s.subtotalCents, discountCents: s.discountCents,
        totalCents: s.totalCents, canceledAt: s.canceledAt, cancelReason: s.cancelReason,
      })
      .from(s)
      .where(inMonth)
      .orderBy(asc(s.number)),
    db
      .select({
        saleId: it.saleId, kind: it.kind, productId: it.productId, serviceId: it.serviceId, description: it.description, unit: it.unit,
        quantity: it.quantity, totalCents: it.totalCents,
        productName: schema.products.name, ncm: schema.products.ncm, cfop: schema.products.cfop, csosn: schema.products.csosn,
        serviceName: schema.services.name, serviceCode: schema.services.serviceCode,
      })
      .from(it)
      .innerJoin(s, eq(s.id, it.saleId))
      .leftJoin(schema.products, eq(schema.products.id, it.productId))
      .leftJoin(schema.services, eq(schema.services.id, it.serviceId))
      .where(and(inMonth, eq(s.status, "completed")))
      .orderBy(asc(s.number), asc(it.id)),
    db
      .selectDistinct({ saleId: schema.salePayments.saleId, method: schema.salePayments.method })
      .from(schema.salePayments)
      .innerJoin(s, eq(s.id, schema.salePayments.saleId))
      .where(inMonth),
    // Notas das vendas do mês, qualquer que seja o dia da emissão: dizem se a venda tem nota.
    db
      .select({ saleId: d.saleId, kind: d.kind, number: d.number, totalCents: d.totalCents })
      .from(d)
      .innerJoin(s, eq(s.id, d.saleId))
      .where(and(inMonth, eq(d.environment, "producao"), inArray(d.status, ["autorizado", "contingencia"]))),
    // Notas emitidas no mês, qualquer que seja o dia da venda: é o que vai na lista e nos XMLs.
    db
      .select({
        id: d.id, kind: d.kind, environment: d.environment, status: d.status, series: d.series, number: d.number, totalCents: d.totalCents,
        accessKey: d.accessKey, protocol: d.protocol, needsCheck: d.needsCheck, createdAt: d.createdAt, saleNumber: s.number,
        xmlStart: sql<string | null>`left(${d.xml}, 200)`,
        cancelEvent: sql<unknown>`case when ${d.status} = 'cancelado' then ${d.cancelEvent} end`,
      })
      .from(d)
      .innerJoin(s, eq(s.id, d.saleId))
      .where(and(eq(d.companyId, companyId), gte(d.createdAt, start), lt(d.createdAt, end)))
      .orderBy(asc(d.kind), asc(d.series), asc(d.number), asc(d.createdAt)),
    db
      .select({
        id: d.id, kind: d.kind, environment: d.environment, status: d.status, series: d.series, number: d.number, totalCents: d.totalCents,
        accessKey: d.accessKey, protocol: d.protocol, createdAt: d.createdAt, canceledAt: d.canceledAt, saleNumber: s.number, cancelEvent: d.cancelEvent,
      })
      .from(d)
      .innerJoin(s, eq(s.id, d.saleId))
      .where(and(
        eq(d.companyId, companyId), eq(d.kind, "nfce"), eq(d.environment, "producao"), eq(d.status, "cancelado"),
        lt(d.createdAt, start), gte(d.canceledAt, start), lt(d.canceledAt, end),
      ))
      .orderBy(asc(d.series), asc(d.number)),
    revenueByPayment(companyId, period.from, period.to),
    opts.receivables
      ? db
          .select({ category: sql<string>`coalesce(${e.category}, 'Sem categoria')`, total: sql<string>`sum(coalesce(${e.paidAmountCents}, ${e.amountCents}))` })
          .from(e)
          .where(and(eq(e.companyId, companyId), eq(e.type, "receber"), isNotNull(e.paidDate), gte(e.paidDate, period.from), lte(e.paidDate, period.to)))
          .groupBy(sql`1`)
          .orderBy(sql`1`)
      : null,
  ]);

  const itemsBySale = Map.groupBy(items, (i) => i.saleId);
  const methodsBySale = Map.groupBy(payments, (p) => p.saleId);
  const docsBySale = Map.groupBy(saleDocs, (x) => x.saleId);

  type ItemRow = { name: string; unit: string; quantity: number; totalCents: number };
  const products = new Map<string, ItemRow & { ncm: string; cfop: string; csosn: string }>();
  const services = new Map<string, ItemRow & { code: string }>();
  const days = new Map<string, { date: string; count: number; goodsCents: number; servicesCents: number; totalCents: number }>();
  const newActivity = (): Activity => ({ totalCents: 0, withNoteCents: 0, withoutNoteCents: 0 });
  const goods = newActivity();
  const serviceTotals = newActivity();
  const add = (a: Activity, cents: number, hasNote: boolean) => {
    a.totalCents += cents;
    a[hasNote ? "withNoteCents" : "withoutNoteCents"] += cents;
  };

  const saleRow = (sale: (typeof sales)[number]) => {
    const notes = (kind: "nfce" | "nfse") => (docsBySale.get(sale.id) ?? []).filter((x) => x.kind === kind).map((x) => String(x.number)).join(", ");
    return {
      ...sale,
      goodsCents: 0,
      servicesCents: 0,
      methods: (methodsBySale.get(sale.id) ?? []).map((p) => paymentLabel(p.method)).sort().join(" + "),
      nfce: notes("nfce"),
      nfse: notes("nfse"),
    };
  };

  const completed = sales.filter((x) => x.status === "completed").map(saleRow);
  let mismatched = 0;
  for (const sale of completed) {
    const lines = itemsBySale.get(sale.id) ?? [];
    const issued = Object.fromEntries((docsBySale.get(sale.id) ?? []).map((x) => [x.kind, x.totalCents]));
    const { goodsCents, servicesCents, net, mismatch } = splitActivities(lines, sale.totalCents, issued);
    Object.assign(sale, { goodsCents, servicesCents });
    if (mismatch) mismatched++;
    lines.forEach((line, i) => {
      const isProduct = line.kind === "product";
      const key = `${line.productId ?? line.serviceId ?? line.description}|${line.unit}`;
      const target: Map<string, ItemRow> = isProduct ? products : services;
      let row = target.get(key);
      if (!row) {
        row = { name: line.productName ?? line.serviceName ?? line.description, unit: line.unit, quantity: 0, totalCents: 0 };
        if (isProduct) {
          products.set(key, Object.assign(row, {
            ncm: line.ncm || settings?.defaultNcm || "",
            cfop: line.cfop || settings?.defaultCfop || "",
            csosn: line.csosn?.trim() || settings?.defaultCsosn || "",
          }));
        } else services.set(key, Object.assign(row, { code: line.serviceCode || settings?.defaultServiceCode || "" }));
      }
      row.quantity = Math.round((row.quantity + Number(line.quantity)) * 1000) / 1000;
      row.totalCents += net[i];
    });
    add(goods, sale.goodsCents, sale.nfce !== "");
    add(serviceTotals, sale.servicesCents, sale.nfse !== "");
    const date = todayISO(sale.createdAt);
    const day = days.get(date) ?? { date, count: 0, goodsCents: 0, servicesCents: 0, totalCents: 0 };
    day.count++;
    day.goodsCents += sale.goodsCents;
    day.servicesCents += sale.servicesCents;
    day.totalCents += sale.totalCents;
    days.set(date, day);
  }
  const canceled = sales.filter((x) => x.status === "canceled").map(saleRow);
  const byValue = <T extends { totalCents: number }>(rows: Iterable<T>) => [...rows].sort((a, b) => b.totalCents - a.totalCents);

  function resumoEvento(x: Parameters<typeof estadoCancelamento>[0]) {
    const estado = estadoCancelamento(x);
    return {
      cancelEvent: undefined, // Não repassar o XML nem a evidência segregada.
      noCancel: estado === "ausente",
      unverified: estado === "nao_comprovado",
      cancelPath: estado === "completo" ? cancelFile(x.accessKey!) : null,
    };
  }
  const docs = monthDocs
    .filter((x) => x.environment === "producao")
    .map((x) => {
      const hasXml = x.xmlStart !== null;
      // Não vai junto com as completas: quem importa a pasta precisa saber que falta algo.
      const noProtocol = faltaProtocolo({ ...x, xml: x.xmlStart });
      const folder = XML_FOLDER[x.status];
      const file = `${x.accessKey ?? `${x.kind}-${x.series}-${x.number}`}.xml`;
      return { ...x, hasXml, noProtocol, ...resumoEvento(x), xmlPath: hasXml && folder !== undefined ? `xml/${noProtocol ? "sem-protocolo" : folder || x.kind}/${file}` : null };
    });

  // Emitida antes e cancelada neste mês: o contador precisa do evento agora, mas a venda não é deste mês.
  const lateCancels = lateDocs.map((x) => ({ ...x, ...resumoEvento(x) }));

  const without = goods.withoutNoteCents + serviceTotals.withoutNoteCents;
  const contingency = docs.filter((x) => x.status === "contingencia").length;
  const toCheck = docs.filter((x) => x.needsCheck).length;
  const canceledWithNote = canceled.filter((x) => x.nfce || x.nfse).length;
  const missingXml = docs.filter((x) => XML_FOLDER[x.status] !== undefined && !x.hasXml).length;
  const noProtocol = docs.filter((x) => x.hasXml && x.noProtocol).length;
  const unverified = [...docs, ...lateCancels].filter((x) => x.unverified).length;
  const noCancel = [...docs, ...lateCancels].filter((x) => x.noCancel).length;
  const tests = monthDocs.length - docs.length;
  const noNcm = [...products.values()].filter((x) => !x.ncm).length;
  const cnpj = company.cnpj || settings?.cnpj || null;
  const warnings = [
    period.partial && "O mês ainda não terminou: os valores vão até o momento em que o arquivo foi gerado.",
    without > 0 && `Vendas sem nota fiscal autorizada: ${formatMoney(without)}. A coluna de notas da aba Vendas mostra quais.`,
    contingency > 0 && `${plural(contingency, "nota em contingência falta", "notas em contingência faltam")} ser transmitida${contingency === 1 ? "" : "s"} à SEFAZ.`,
    toCheck > 0 && `${plural(toCheck, "nota precisa", "notas precisam")} de conferência na SEFAZ (envio ou cancelamento sem resposta).`,
    canceledWithNote > 0 && `${plural(canceledWithNote, "venda cancelada continua com nota autorizada", "vendas canceladas continuam com nota autorizada")} ou em contingência.`,
    mismatched > 0 && `${plural(mismatched, "venda tem", "vendas têm")} nota com valor diferente do registrado na venda. O arquivo usa o valor da venda.`,
    missingXml > 0 && `${plural(missingXml, "nota está sem o XML guardado e ficou", "notas estão sem o XML guardado e ficaram")} fora do pacote.`,
    noProtocol > 0 && `${plural(noProtocol, "NFC-e está com o XML", "NFC-e estão com o XML")} sem o protocolo da SEFAZ, na pasta sem-protocolo. Baixe o XML completo no portal da SEFAZ antes de enviar.`,
    lateCancels.length > 0 &&
      `${plural(lateCancels.length, "NFC-e de mês anterior foi cancelada", "NFC-e de meses anteriores foram canceladas")} neste mês. Avise o contador: o faturamento do mês da venda pode mudar. Veja a aba Notas fiscais.`,
    unverified > 0 && `XML de cancelamento não comprovado em ${plural(unverified, "nota", "notas")}. Baixe o evento no portal da SEFAZ antes de enviar.`,
    noCancel > 0 && `${plural(noCancel, "NFC-e cancelada está", "NFC-e canceladas estão")} sem o XML do cancelamento. Baixe o evento no portal da SEFAZ antes de enviar.`,
    noNcm > 0 && `${plural(noNcm, "produto sem NCM vendido", "produtos sem NCM vendidos")} no mês. Veja a aba Produtos.`,
    tests > 0 && `${plural(tests, "nota de teste", "notas de teste")} (simulação ou homologação) sem valor fiscal, fora deste arquivo.`,
    !cnpj && "A empresa está sem CNPJ no cadastro.",
  ].filter((x): x is string => Boolean(x));

  return {
    period,
    company: { name: settings?.legalName || company.name, slug: fileSlug(company.tradeName || company.name), cnpj, stateRegistration: settings?.stateRegistration ?? null, municipalRegistration: settings?.municipalRegistration ?? null },
    totals: {
      count: completed.length,
      subtotalCents: sumBy(completed, (x) => x.subtotalCents),
      discountCents: sumBy(completed, (x) => x.discountCents),
      totalCents: sumBy(completed, (x) => x.totalCents),
      goods,
      services: serviceTotals,
    },
    days: [...days.values()].sort((a, b) => a.date.localeCompare(b.date)),
    sales: completed,
    canceled,
    products: byValue(products.values()),
    services: byValue(services.values()),
    payments: payTotals,
    docs,
    lateCancels,
    receivables: receivables?.map((r) => ({ category: r.category, totalCents: Number(r.total) })) ?? null,
    warnings,
  };
}

function summarySheet(data: AccountantData): Sheet {
  const { period, company, totals } = data;
  const rows: Cell[][] = [
    [cell.title("Faturamento para o contador")],
    [cell.bold(company.name)],
    ["CNPJ", company.cnpj ? formatDocument(company.cnpj) : "não informado"],
    ...(company.stateRegistration ? [["Inscrição estadual", company.stateRegistration]] : []),
    ...(company.municipalRegistration ? [["Inscrição municipal", company.municipalRegistration]] : []),
    ["Mês", `${monthLabel(period.month)} (${formatDate(period.from)} a ${formatDate(period.to)})`],
    ["Gerado em", formatDateTime(new Date())],
    [],
    [cell.bold("Receita do mês"), cell.boldRight("Total"), cell.boldRight("Com nota"), cell.boldRight("Sem nota")],
    ...([["Venda de mercadorias", totals.goods], ["Prestação de serviços", totals.services]] as const).map(([label, a]) => [
      label, cell.money(a.totalCents), cell.money(a.withNoteCents), cell.money(a.withoutNoteCents),
    ]),
    [
      cell.bold("Faturamento"),
      cell.money(totals.totalCents, true),
      cell.money(totals.goods.withNoteCents + totals.services.withNoteCents, true),
      cell.money(totals.goods.withoutNoteCents + totals.services.withoutNoteCents, true),
    ],
    [],
    ["Vendas concluídas", cell.int(totals.count)],
    ["Valor antes dos descontos", cell.money(totals.subtotalCents)],
    ["Descontos dados (já fora do faturamento)", cell.money(totals.discountCents)],
    ["Vendas canceladas (fora do faturamento)", cell.money(sumBy(data.canceled, (x) => x.totalCents))],
    [],
    [cell.bold("Vendas por forma de pagamento"), cell.boldRight("Valor")],
    ...data.payments.map((p) => [paymentLabel(p.method), cell.money(p.totalCents)]),
    [],
    [cell.bold("Contas a receber recebidas no mês (não somadas acima)"), cell.boldRight("Valor")],
    ...(data.receivables === null
      ? [["Não incluídas: quem gerou o arquivo está sem acesso ao Financeiro."]]
      : data.receivables.length
        ? data.receivables.map((r) => [r.category, cell.money(r.totalCents)])
        : [["Nenhuma"]]),
    [],
    [cell.bold("Conferir")],
    ...(data.warnings.length ? data.warnings.map((w) => [cell.wrap(w)]) : [["Nenhuma pendência encontrada."]]),
    [],
    [cell.bold("Como os valores foram calculados")],
    [cell.wrap("Receita por competência: a venda conta inteira no dia em que foi feita, também quando é a prazo.")],
    [cell.wrap("O desconto da venda foi dividido entre os itens na proporção do valor de cada um.")],
    [cell.wrap("NCM, CFOP, CSOSN e código de serviço são os do cadastro na data em que o arquivo foi gerado.")],
  ];
  return { name: "Resumo", widths: [64, 32, 16, 16], rows };
}

function situacaoXml(x: AccountantData["docs"][number]) {
  const nota = !x.hasXml ? "Não guardado" : x.noProtocol ? "Falta o protocolo" : "";
  const evento = x.unverified ? "XML do cancelamento não comprovado" : x.noCancel ? "Falta o cancelamento" : "";
  return [nota, evento].filter(Boolean).join(" / ") || (x.status === "contingencia" ? "A transmitir" : "Guardado");
}

function workbook(data: AccountantData): Sheet[] {
  const { totals } = data;
  const total = (label: string, blanks: number, ...rest: Cell[]): Cell[] => [cell.bold(label), ...Array<Cell>(blanks).fill(null), ...rest];
  const withTotal = (sheet: Sheet, row: Cell[]): Sheet => (sheet.rows.length > 1 ? { ...sheet, rows: [...sheet.rows, row], total: true } : sheet);
  return [
    summarySheet(data),
    withTotal(
      {
        name: "Por dia",
        header: true,
        widths: [14, 10, 16, 16, 16],
        rows: [["Dia", "Vendas", "Mercadorias", "Serviços", "Total"], ...data.days.map((x) => [cell.date(x.date), cell.int(x.count), cell.money(x.goodsCents), cell.money(x.servicesCents), cell.money(x.totalCents)])],
      },
      total("Total", 0, cell.int(totals.count, true), cell.money(totals.goods.totalCents, true), cell.money(totals.services.totalCents, true), cell.money(totals.totalCents, true)),
    ),
    withTotal(
      {
        name: "Vendas",
        header: true,
        widths: [10, 18, 14, 14, 14, 14, 14, 32, 14, 14],
        rows: [
          ["Venda", "Data", "Subtotal", "Desconto", "Total", "Mercadorias", "Serviços", "Pagamento", "NFC-e nº", "NFS-e nº"],
          ...data.sales.map((x) => [
            cell.int(x.number), cell.dateTime(x.createdAt), cell.money(x.subtotalCents), cell.money(x.discountCents), cell.money(x.totalCents),
            cell.money(x.goodsCents), cell.money(x.servicesCents), x.methods, x.nfce, x.nfse,
          ]),
        ],
      },
      total("Total", 1, ...[totals.subtotalCents, totals.discountCents, totals.totalCents, totals.goods.totalCents, totals.services.totalCents].map((v) => cell.money(v, true))),
    ),
    withTotal(
      {
        name: "Produtos",
        header: true,
        widths: [44, 12, 10, 10, 10, 14, 16],
        rows: [
          ["Produto", "NCM", "CFOP", "CSOSN", "Unidade", "Quantidade", "Valor vendido"],
          ...data.products.map((x) => [x.name, x.ncm, x.cfop, x.csosn, x.unit, cell.qty(x.quantity), cell.money(x.totalCents)]),
        ],
      },
      total("Total", 5, cell.money(totals.goods.totalCents, true)),
    ),
    withTotal(
      {
        name: "Serviços",
        header: true,
        widths: [44, 18, 14, 16],
        rows: [["Serviço", "Código de serviço", "Quantidade", "Valor vendido"], ...data.services.map((x) => [x.name, x.code, cell.qty(x.quantity), cell.money(x.totalCents)])],
      },
      total("Total", 2, cell.money(totals.services.totalCents, true)),
    ),
    {
      name: "Notas fiscais",
      header: true,
      widths: [10, 8, 10, 18, 10, 14, 32, 54, 22, 54, 72],
      rows: [
        ["Tipo", "Série", "Número", "Emissão", "Venda", "Valor", "Situação", "Chave de acesso", "Protocolo", "XML", "Arquivo XML"],
        ...data.docs.map((x) => [
          KIND_LABEL[x.kind], x.series, cell.int(x.number), cell.dateTime(x.createdAt), cell.int(x.saleNumber), cell.money(x.totalCents),
          x.needsCheck ? "A conferir na SEFAZ" : FISCAL_STATUS_LABELS[x.status], x.accessKey ?? "", x.protocol ?? "",
          situacaoXml(x), x.xmlPath ?? "",
        ]),
        ...data.lateCancels.map((x) => [
          KIND_LABEL[x.kind], x.series, cell.int(x.number), cell.dateTime(x.createdAt), cell.int(x.saleNumber), cell.money(x.totalCents),
          `Mês anterior, cancelada em ${formatDate(todayISO(x.canceledAt!))}`, x.accessKey ?? "", x.protocol ?? "",
          x.unverified ? "XML do cancelamento não comprovado" : x.noCancel ? "Falta o cancelamento" : "Só o cancelamento", x.cancelPath ?? "",
        ]),
      ],
    },
    {
      name: "Vendas canceladas",
      header: true,
      widths: [10, 18, 18, 14, 44, 14, 14],
      rows: [
        ["Venda", "Data", "Cancelada em", "Total", "Motivo", "NFC-e nº", "NFS-e nº"],
        ...data.canceled.map((x) => [
          cell.int(x.number), cell.dateTime(x.createdAt), x.canceledAt ? cell.dateTime(x.canceledAt) : null, cell.money(x.totalCents), x.cancelReason ?? "", x.nfce, x.nfse,
        ]),
      ],
    },
  ];
}

export type AccountantFile = { name: string; type: string; body: Buffer };

/** Só a planilha quando não há nota com XML no mês; senão um ZIP com a planilha e os XMLs. */
export async function buildAccountantFile(companyId: string, data: AccountantData): Promise<AccountantFile> {
  const { month } = data.period;
  const base = `contador-${data.company.slug}-${month}`;
  const book = await buildXlsx(workbook(data));
  const paths = new Map(data.docs.flatMap((x) => (x.xmlPath ? [[x.id, x.xmlPath] as const] : [])));
  const cancelPaths = new Map([...data.docs, ...data.lateCancels].flatMap((x) => (x.cancelPath ? [[x.id, x.cancelPath] as const] : [])));
  if (paths.size + cancelPaths.size === 0) return { name: `${base}.xlsx`, type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", body: book };
  const xmls = await db
    .select()
    .from(d)
    .where(and(eq(d.companyId, companyId), inArray(d.id, [...new Set([...paths.keys(), ...cancelPaths.keys()])])));
  const entries = xmls
    .flatMap((x) => [
      { name: paths.get(x.id), data: x.xml ?? "" },
      { name: cancelPaths.get(x.id), data: cancelPaths.has(x.id) ? xmlDoCancelamento(x) : null },
    ])
    .filter((x): x is { name: string; data: string } => x.name !== undefined && x.data !== null)
    .sort((a, b) => a.name.localeCompare(b.name));
  return { name: `${base}.zip`, type: "application/zip", body: await buildZip([{ name: `faturamento-${month}.xlsx`, data: book }, ...entries]) };
}
