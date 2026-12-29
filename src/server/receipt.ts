import "server-only";
import QRCode from "qrcode";
import { getCurrentCompany, requireSession } from "@/server/auth";
import { getSale, saleScope } from "@/server/sales";
import { listSaleDocuments } from "@/server/fiscal/emit";
import { getFiscalSettings } from "@/server/fiscal/settings";
import { canOpenSales } from "@/lib/permissions";
import { formatDateTime, formatDocument, formatMoney, formatQuantity } from "@/lib/format";
import { isUuid } from "@/lib/ids";
import { formatDate } from "@/lib/finance";
import { paymentLabel } from "@/lib/sales";
import { formatAccessKey } from "@/lib/fiscal/venda";
import type { ReceiptData } from "@/lib/receipt-data";

/**
 * Cupom da venda, dentro do que a pessoa pode ver (null se não puder ou não existir).
 * Com NFC-e autorizada vira o DANFE NFC-e (chave, protocolo e QR Code de consulta);
 * sem nota, sai como comprovante "não é documento fiscal".
 */
export async function getReceipt(id: string): Promise<ReceiptData | null> {
  const session = await requireSession();
  if (!canOpenSales(session) || !isUuid(id)) return null;
  const [company, data, fiscal, docs] = await Promise.all([
    getCurrentCompany(),
    getSale(session.companyId, id, saleScope(session)),
    getFiscalSettings(session.companyId),
    listSaleDocuments(session.companyId, id),
  ]);
  if (!data) return null;
  const { sale, items, payments, installments } = data;
  const nfce = docs.find((d) => d.kind === "nfce" && ["autorizado", "simulado", "contingencia"].includes(d.status));
  const contingencia = nfce?.status === "contingencia";

  const notices: string[] = [];
  if (nfce && nfce.environment !== "producao")
    notices.push(`EMITIDA EM AMBIENTE DE ${nfce.environment === "simulacao" ? "SIMULAÇÃO" : "HOMOLOGAÇÃO"} - SEM VALOR FISCAL`);
  if (contingencia) notices.push("EMITIDA EM CONTINGÊNCIA - Pendente de autorização");
  if (sale.status === "canceled") notices.push("VENDA CANCELADA");

  const summary: [string, string][] = [
    ["Qtd. total de itens", String(items.length)],
    ["Subtotal", formatMoney(sale.subtotalCents)],
  ];
  if (sale.discountCents > 0) summary.push(["Desconto", `-${formatMoney(sale.discountCents)}`]);
  const paid: [string, string][] = payments.map((p) => [paymentLabel(p.method), formatMoney(p.amountCents)]);
  if (sale.changeCents > 0) paid.push(["Troco", formatMoney(sale.changeCents)]);
  for (const i of installments) paid.push([`Parcela ${i.installment}/${i.installments} ${formatDate(i.dueDate)}`, formatMoney(i.amountCents)]);

  const footer = [`Venda nº ${sale.number} · ${formatDateTime(sale.createdAt)}`];
  if (data.customerName) footer.push(`Cliente: ${data.customerName}`);
  if (data.userName) footer.push(`Atendente: ${data.userName}`);
  if (installments.length) footer.push("Assinatura do cliente:", "_".repeat(30));

  const nfceLines: string[] = [];
  if (nfce?.accessKey)
    nfceLines.push(
      "Consulte pela Chave de Acesso em",
      `www.sefaz.${(fiscal?.state ?? "").toLowerCase()}.gov.br/nfce/consulta`,
      formatAccessKey(nfce.accessKey),
    );
  if (nfce?.protocol) nfceLines.push(`Protocolo de autorização: ${nfce.protocol}`);

  return {
    company: {
      name: fiscal?.tradeName || company.tradeName || company.name,
      legalName: fiscal?.legalName || null,
      document: fiscal?.cnpj ? `CNPJ ${formatDocument(fiscal.cnpj)}${fiscal.stateRegistration ? ` IE ${fiscal.stateRegistration}` : ""}` : null,
      address: fiscal?.street
        ? `${fiscal.street}, ${fiscal.number}${fiscal.district ? ` - ${fiscal.district}` : ""}${fiscal.city ? ` - ${fiscal.city}/${fiscal.state}` : ""}`
        : null,
      logoVersion: company.logoVersion,
    },
    title:
      nfce?.status === "autorizado" || contingencia
        ? "DANFE NFC-e - Documento Auxiliar da Nota Fiscal de Consumidor Eletrônica"
        : "COMPROVANTE DE VENDA - NÃO É DOCUMENTO FISCAL",
    notices,
    items: items.map((i) => ({
      description: i.description,
      detail: `${formatQuantity(i.quantity)} ${i.unit} x ${formatMoney(i.unitPriceCents)}`,
      total: formatMoney(i.totalCents),
    })),
    summary,
    total: formatMoney(sale.totalCents),
    payments: paid,
    footer,
    nfce: nfce
      ? {
          header: `NFC-e nº ${nfce.number} Série ${nfce.series} ${formatDateTime(nfce.createdAt)}`,
          lines: nfceLines,
          qrUrl: nfce.qrCodeUrl,
          qrSvg: nfce.qrCodeUrl ? await QRCode.toString(nfce.qrCodeUrl, { type: "svg", margin: 0, width: 150 }) : null,
          note: !nfce.accessKey && nfce.status === "simulado" ? "(simulação: sem chave de acesso)" : null,
        }
      : null,
  };
}
