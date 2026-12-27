import { notFound, redirect } from "next/navigation";
import QRCode from "qrcode";
import { getCurrentCompany, requireSession } from "@/server/auth";
import { canOpenSales } from "@/lib/permissions";
import { getSale, saleScope } from "@/server/sales";
import { listSaleDocuments } from "@/server/fiscal/emit";
import { getFiscalSettings } from "@/server/fiscal/settings";
import { formatDateTime, formatDocument, formatMoney, formatQuantity } from "@/lib/format";
import { isUuid } from "@/lib/ids";
import { paymentLabel } from "@/lib/sales";
import { formatAccessKey } from "@/lib/fiscal/venda";
import { CompanyLogo } from "@/components/company-logo";
import { PrintButton } from "./print-button";

export const metadata = { title: "Cupom" };

/**
 * Cupom de 80 mm. Com NFC-e autorizada vira o DANFE NFC-e (chave, protocolo e QR Code de consulta);
 * sem nota, sai como comprovante "não é documento fiscal".
 */
export default async function ReceiptPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ imprimir?: string }>;
}) {
  const { id } = await params;
  const { imprimir } = await searchParams;
  const session = await requireSession();
  if (!canOpenSales(session)) redirect("/painel");
  const company = await getCurrentCompany();
  const data = isUuid(id) ? await getSale(session.companyId, id, saleScope(session)) : null;
  if (!data) notFound();
  const { sale, items, payments } = data;
  const [fiscal, docs] = await Promise.all([getFiscalSettings(session.companyId), listSaleDocuments(session.companyId, id)]);
  const nfce = docs.find((d) => d.kind === "nfce" && ["autorizado", "simulado", "contingencia"].includes(d.status));
  const contingencia = nfce?.status === "contingencia";
  const qrSvg = nfce?.qrCodeUrl ? await QRCode.toString(nfce.qrCodeUrl, { type: "svg", margin: 0, width: 150 }) : null;
  const semValor = nfce && nfce.environment !== "producao";

  const line = "border-t border-dashed border-slate-400 my-2";
  return (
    <div className="mx-auto w-[302px] p-3 font-mono text-[11px] leading-tight text-black print:w-[72mm] print:p-0">
      <PrintButton auto={imprimir === "1"} />
      <div className="text-center">
        {company.logoVersion && (
          // Tons de cinza: é assim que a impressora térmica imprime.
          <CompanyLogo version={company.logoVersion} name={company.tradeName ?? company.name} className="mb-2 h-20 max-w-full p-0 grayscale" />
        )}
        <p className="text-sm font-bold">{fiscal?.tradeName || company.tradeName || company.name}</p>
        {fiscal?.legalName && <p>{fiscal.legalName}</p>}
        {fiscal?.cnpj && <p>CNPJ {formatDocument(fiscal.cnpj)}{fiscal.stateRegistration ? ` IE ${fiscal.stateRegistration}` : ""}</p>}
        {fiscal?.street && (
          <p>
            {fiscal.street}, {fiscal.number} {fiscal.district ? `- ${fiscal.district}` : ""} {fiscal.city ? `- ${fiscal.city}/${fiscal.state}` : ""}
          </p>
        )}
      </div>
      <div className={line} />
      <p className="text-center font-bold">
        {nfce?.status === "autorizado" || contingencia
          ? "DANFE NFC-e - Documento Auxiliar da Nota Fiscal de Consumidor Eletrônica"
          : "COMPROVANTE DE VENDA - NÃO É DOCUMENTO FISCAL"}
      </p>
      {semValor && <p className="text-center font-bold">EMITIDA EM AMBIENTE DE {nfce.environment === "simulacao" ? "SIMULAÇÃO" : "HOMOLOGAÇÃO"} - SEM VALOR FISCAL</p>}
      {contingencia && (
        <p className="text-center font-bold">EMITIDA EM CONTINGÊNCIA - Pendente de autorização</p>
      )}
      {sale.status === "canceled" && <p className="text-center font-bold">VENDA CANCELADA</p>}
      <div className={line} />
      <table className="w-full">
        <tbody>
          {items.map((i) => (
            <tr key={i.id} className="align-top">
              <td className="pr-1">
                {i.description}
                <br />
                {formatQuantity(i.quantity)} {i.unit} x {formatMoney(i.unitPriceCents)}
              </td>
              <td className="text-right whitespace-nowrap">{formatMoney(i.totalCents)}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <div className={line} />
      <p className="flex justify-between">
        <span>Qtd. total de itens</span>
        <span>{items.length}</span>
      </p>
      <p className="flex justify-between">
        <span>Subtotal</span>
        <span>{formatMoney(sale.subtotalCents)}</span>
      </p>
      {sale.discountCents > 0 && (
        <p className="flex justify-between">
          <span>Desconto</span>
          <span>-{formatMoney(sale.discountCents)}</span>
        </p>
      )}
      <p className="flex justify-between text-sm font-bold">
        <span>VALOR A PAGAR</span>
        <span>{formatMoney(sale.totalCents)}</span>
      </p>
      {payments.map((p) => (
        <p key={p.id} className="flex justify-between">
          <span>{paymentLabel(p.method)}</span>
          <span>{formatMoney(p.amountCents)}</span>
        </p>
      ))}
      {sale.changeCents > 0 && (
        <p className="flex justify-between">
          <span>Troco</span>
          <span>{formatMoney(sale.changeCents)}</span>
        </p>
      )}
      <div className={line} />
      <p>
        Venda nº {sale.number} · {formatDateTime(sale.createdAt)}
      </p>
      {data.customerName && <p>Cliente: {data.customerName}</p>}
      {data.userName && <p>Atendente: {data.userName}</p>}
      {nfce && (
        <>
          <div className={line} />
          <p className="text-center">
            NFC-e nº {nfce.number} Série {nfce.series} {formatDateTime(nfce.createdAt)}
          </p>
          {nfce.accessKey && (
            <>
              <p className="text-center">Consulte pela Chave de Acesso em</p>
              <p className="text-center">www.sefaz.{(fiscal?.state ?? "").toLowerCase()}.gov.br/nfce/consulta</p>
              <p className="text-center break-all">{formatAccessKey(nfce.accessKey)}</p>
            </>
          )}
          {nfce.protocol && <p className="text-center">Protocolo de autorização: {nfce.protocol}</p>}
          {qrSvg && <div className="mx-auto mt-2 w-[150px]" dangerouslySetInnerHTML={{ __html: qrSvg }} />}
          {!nfce.accessKey && nfce.status === "simulado" && <p className="text-center">(simulação: sem chave de acesso)</p>}
        </>
      )}
      <div className={line} />
      <p className="text-center">Obrigado pela preferência!</p>
    </div>
  );
}
