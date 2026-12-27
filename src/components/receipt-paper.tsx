"use client";

import type { ReceiptData } from "@/lib/receipt-data";
import { CompanyLogo } from "./company-logo";
import { useDeviceSettings } from "./device-settings";
import { cx } from "./ui";

const RULE = "my-2 border-t border-dashed border-slate-400";

function Row({ label, value, className }: { label: string; value: string; className?: string }) {
  return (
    <p className={cx("flex justify-between gap-2", className)}>
      <span>{label}</span>
      <span className="whitespace-nowrap">{value}</span>
    </p>
  );
}

/** Cupom na tela e na impressora instalada, na largura da bobina escolhida em Aparelhos. */
export function ReceiptPaper({ data }: { data: ReceiptData }) {
  const { paper } = useDeviceSettings();
  const { company, nfce } = data;
  return (
    <div
      data-paper={paper}
      className={cx(
        "mx-auto p-3 font-mono leading-tight text-black print:p-0 print:pt-[2mm]",
        paper === 58 ? "w-[219px] text-[10px] print:w-[48mm]" : "w-[302px] text-[11px] print:w-[72mm]",
      )}
    >
      {/* Sem margem de folha: na bobina ela comeria a largura do cupom. */}
      <style>{"@page { margin: 0 }"}</style>
      <div className="text-center">
        {company.logoVersion && (
          // Tons de cinza: é assim que a impressora térmica imprime.
          <CompanyLogo version={company.logoVersion} name={company.name} className="mb-2 h-20 max-w-full p-0 grayscale" />
        )}
        <p className="text-sm font-bold">{company.name}</p>
        {company.legalName && <p>{company.legalName}</p>}
        {company.document && <p>{company.document}</p>}
        {company.address && <p>{company.address}</p>}
      </div>
      <div className={RULE} />
      <p className="text-center font-bold">{data.title}</p>
      {data.notices.map((n) => (
        <p key={n} className="text-center font-bold">
          {n}
        </p>
      ))}
      <div className={RULE} />
      <table className="w-full">
        <tbody>
          {data.items.map((i, k) => (
            <tr key={k} className="align-top">
              <td className="pr-1">
                {i.description}
                <br />
                {i.detail}
              </td>
              <td className="text-right whitespace-nowrap">{i.total}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <div className={RULE} />
      {data.summary.map(([l, v]) => (
        <Row key={l} label={l} value={v} />
      ))}
      <Row label="VALOR A PAGAR" value={data.total} className="text-sm font-bold" />
      {data.payments.map(([l, v], k) => (
        <Row key={k} label={l} value={v} />
      ))}
      <div className={RULE} />
      {data.footer.map((f) => (
        <p key={f}>{f}</p>
      ))}
      {nfce && (
        <>
          <div className={RULE} />
          <p className="text-center">{nfce.header}</p>
          {nfce.lines.map((l) => (
            <p key={l} className="text-center break-words">
              {l}
            </p>
          ))}
          {nfce.qrSvg && <div className="mx-auto mt-2 w-[150px]" dangerouslySetInnerHTML={{ __html: nfce.qrSvg }} />}
          {nfce.note && <p className="text-center">{nfce.note}</p>}
        </>
      )}
      <div className={RULE} />
      <p className="text-center">Obrigado pela preferência!</p>
    </div>
  );
}
