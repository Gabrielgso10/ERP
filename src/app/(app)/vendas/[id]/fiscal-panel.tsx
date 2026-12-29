"use client";

import { useActionState, useState, useTransition } from "react";
import Link from "next/link";
import { askConfirm } from "@/components/confirm";
import { Button, Card, Field, FormMessage, Input, cx } from "@/components/ui";
import { FALTA_CANCELAMENTO, NAO_COMPROVADO } from "@/lib/fiscal/evento-cancelamento";
import { FALTA_PROTOCOLO } from "@/lib/fiscal/xml-autorizado";
import type { FormState } from "@/lib/validators";
import {
  cancelDocumentAction,
  contingencyNewNumberAction,
  emitDocumentAction,
  manualCheckAction,
  retryUncertainAction,
  transmitContingencyAction,
} from "./fiscal-actions";

export type PanelDoc = {
  id: string;
  kind: "nfce" | "nfse";
  status: string;
  statusLabel: string;
  environment: string;
  number: number;
  series: string;
  total: string;
  accessKey: string | null;
  message: string | null;
  createdAt: string;
  cancelReason: string | null;
  needsCheck: boolean;
  /** Autorizada, mas o XML guardado não traz o protocolo. */
  noProtocol: boolean;
  hasXml: boolean;
  cancelXml: "completo" | "ausente" | "nao_comprovado" | null;
  /** Resultados que a gestão pode registrar depois de consultar a chave (vazio quando não há conferência). */
  checkOptions: string[];
};

const CHECK_LABELS: Record<string, string> = {
  autorizada: "Consta autorizada",
  cancelada: "Consta cancelada",
  nao_consta: "Não consta na SEFAZ",
  cancelamento_nao_registrado: "Cancelamento não consta",
};

function ManualCheck({ doc, saleId }: { doc: PanelDoc; saleId: string }) {
  const [open, setOpen] = useState(false);
  const [result, setResult] = useState(doc.checkOptions[0] ?? "");
  const [state, action, pending] = useActionState(manualCheckAction.bind(null, doc.id, saleId), {});
  if (!open) {
    return (
      <button type="button" className="text-xs font-medium text-slate-800 underline" onClick={() => setOpen(true)}>
        Registrar conferência na SEFAZ
      </button>
    );
  }
  const needsProtocol = result === "autorizada" || result === "cancelada";
  return (
    <form action={action} className="mt-2 w-full space-y-2 rounded-md border border-slate-200 p-3">
      <p className="text-xs text-slate-600">
        Consulte a chave no portal da SEFAZ e registre o que aparece lá. Fica gravado quem registrou, quando e a justificativa.
      </p>
      <div className="flex flex-wrap items-end gap-2">
        <Field label="Resultado da consulta" name="result">
          <select
            name="result"
            value={result}
            onChange={(e) => setResult(e.target.value)}
            className="rounded-md border border-slate-300 px-3 py-2 text-sm"
          >
            {doc.checkOptions.map((o) => (
              <option key={o} value={o}>
                {CHECK_LABELS[o] ?? o}
              </option>
            ))}
          </select>
        </Field>
        {needsProtocol && (
          <Field label={result === "cancelada" ? "Protocolo do cancelamento" : "Protocolo de autorização"} name="protocol">
            <Input name="protocol" inputMode="numeric" pattern="[123][0-9]{14}" required />
          </Field>
        )}
        <Field label="Justificativa (data e onde consultou)" name="justification" className="min-w-64 flex-1">
          <Input name="justification" minLength={15} maxLength={500} required />
        </Field>
        <Button disabled={pending}>{pending ? "Registrando..." : "Registrar"}</Button>
      </div>
      <FormMessage message={state.message} ok={state.ok} />
    </form>
  );
}

function label(doc: PanelDoc) {
  if (!doc.needsCheck) return doc.statusLabel;
  if (doc.status === "erro") return "Substituída: conferir";
  if (doc.status === "processando") return "Sem confirmação: conferir";
  return `${doc.statusLabel}: conferir`;
}

const KIND = { nfce: "NFC-e", nfse: "NFS-e" } as const;

function statusClass(s: string) {
  if (s === "autorizado") return "bg-success-100 text-success-800";
  if (s === "simulado") return "bg-sky-100 text-sky-800";
  if (s === "processando" || s === "contingencia") return "bg-amber-100 text-amber-800";
  if (s === "cancelado") return "bg-slate-200 text-slate-700";
  return "bg-red-100 text-red-700";
}

function CancelDoc({ doc, saleId }: { doc: PanelDoc; saleId: string }) {
  const [open, setOpen] = useState(false);
  const [state, action, pending] = useActionState(cancelDocumentAction.bind(null, doc.id, saleId), {});
  if (!open) {
    return (
      <button type="button" className="text-xs text-red-600 hover:underline" onClick={() => setOpen(true)}>
        Cancelar nota
      </button>
    );
  }
  return (
    <form action={action} className="mt-2 flex flex-wrap items-end gap-2">
      <Field label="Justificativa (mín. 15 caracteres)" name="reason" error={state.errors?.reason} className="min-w-64 flex-1">
        <Input name="reason" defaultValue={state.values?.reason} minLength={15} maxLength={255} required />
      </Field>
      <Button variant="danger" disabled={pending}>
        {pending ? "Cancelando..." : "Confirmar cancelamento"}
      </Button>
      <div className="w-full">
        <FormMessage message={state.message} ok={state.ok} />
      </div>
    </form>
  );
}

export function FiscalPanel({
  saleId,
  docs,
  canEmit,
  canOperate,
  canCancel,
  hint,
}: {
  saleId: string;
  docs: PanelDoc[];
  canEmit: ("nfce" | "nfse")[];
  /** Emitir, reenviar e contingência. Sem isso o painel só mostra as notas. */
  canOperate: boolean;
  canCancel: boolean;
  hint?: string;
}) {
  const [result, setResult] = useState<FormState>({});
  const [pending, start] = useTransition();

  return (
    <Card>
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <h2 className="font-semibold">Nota fiscal</h2>
        <div className="flex flex-wrap gap-2">
          {canEmit.map((kind) => (
            <Button
              key={kind}
              type="button"
              disabled={pending}
              onClick={() => start(async () => setResult(await emitDocumentAction(saleId, kind)))}
            >
              {pending ? "Emitindo..." : `Emitir ${KIND[kind]}`}
            </Button>
          ))}
          <a
            href={`/vendas/${saleId}/cupom`}
            target="_blank"
            rel="noreferrer"
            className="btn-secondary"
          >
            Imprimir cupom
          </a>
        </div>
      </div>
      <FormMessage message={result.message} ok={result.ok} />
      {hint && <p className="mb-2 text-sm text-slate-500">{hint}</p>}
      {docs.length === 0 ? (
        <p className="text-sm text-slate-500">Nenhuma nota emitida para esta venda.</p>
      ) : (
        <ul className="divide-y divide-slate-100 text-sm">
          {docs.map((doc) => (
            <li key={doc.id} className="py-3">
              <div className="flex flex-wrap items-center gap-2">
                <strong>
                  {KIND[doc.kind]} nº {doc.number}
                </strong>
                <span className="text-slate-500">série {doc.series}</span>
                <span className={cx("rounded-full px-2 py-0.5 text-xs font-medium", statusClass(doc.needsCheck ? "processando" : doc.status))}>{label(doc)}</span>
                {doc.environment !== "produção" && (
                  <span className="rounded-full bg-slate-100 px-2 py-0.5 text-xs text-slate-600">{doc.environment}</span>
                )}
                <span className="ml-auto">{doc.total}</span>
              </div>
              <p className="text-xs text-slate-500">{doc.createdAt}</p>
              {doc.accessKey && <p className="font-mono text-xs break-all text-slate-600">Chave: {doc.accessKey}</p>}
              {doc.message && <p className={cx("text-xs", doc.status === "rejeitado" ? "text-red-700" : "text-slate-600")}>{doc.message}</p>}
              {doc.noProtocol && <p className="text-xs text-amber-800">{FALTA_PROTOCOLO}</p>}
              {doc.cancelXml === "ausente" && <p className="text-xs text-amber-800">{FALTA_CANCELAMENTO}</p>}
              {doc.cancelXml === "nao_comprovado" && <p className="text-xs text-amber-800">{NAO_COMPROVADO}</p>}
              {doc.cancelReason && <p className="text-xs text-slate-600">Motivo do cancelamento: {doc.cancelReason}</p>}
              <div className="mt-1 flex flex-wrap gap-3">
                <Link href={`/notas/${doc.id}/xml`} prefetch={false} className="text-xs text-emerald-700 hover:underline">
                  Baixar {doc.hasXml ? "XML" : "dados (JSON)"}
                </Link>
                {doc.cancelXml === "completo" && (
                  <Link href={`/notas/${doc.id}/xml?evento=cancelamento`} prefetch={false} className="text-xs text-emerald-700 hover:underline">
                    Baixar XML do cancelamento
                  </Link>
                )}
                {canCancel && !doc.needsCheck && ((doc.kind === "nfce" && doc.status === "autorizado") || doc.status === "simulado") && <CancelDoc doc={doc} saleId={saleId} />}
                {canOperate && doc.needsCheck && doc.status === "processando" && (
                  <>
                    <button
                      type="button"
                      disabled={pending}
                      onClick={() => start(async () => setResult(await retryUncertainAction(doc.id)))}
                      className="text-xs font-medium text-amber-800 underline disabled:opacity-50"
                    >
                      Tentar de novo
                    </button>
                    <button
                      type="button"
                      disabled={pending}
                      onClick={async () => {
                        if (
                          await askConfirm({
                            message: "Emitir em contingência com outro número? Esta nota continua a conferir na SEFAZ.",
                            confirmLabel: "Emitir em contingência",
                            danger: true,
                          })
                        ) {
                          start(async () => setResult(await contingencyNewNumberAction(doc.id)));
                        }
                      }}
                      className="text-xs font-medium text-amber-800 underline disabled:opacity-50"
                    >
                      Emitir em contingência com outro número
                    </button>
                  </>
                )}
                {canCancel && doc.checkOptions.length > 0 && <ManualCheck doc={doc} saleId={saleId} />}
                {doc.needsCheck && doc.status === "erro" && canCancel && (
                  <span className="text-xs text-slate-600">
                    Se esta nota constar autorizada, cancele pelo portal da SEFAZ (substituição) e registre aqui.
                  </span>
                )}
                {doc.kind === "nfse" && doc.status === "autorizado" && canCancel && (
                  <span>Cancelamento de NFS-e indisponível. Consulte o portal emissor.</span>
                )}
                {canOperate && doc.status === "contingencia" && (
                  <button
                    type="button"
                    disabled={pending}
                    onClick={() => start(async () => setResult(await transmitContingencyAction(doc.id)))}
                    className="text-xs font-medium text-amber-800 underline disabled:opacity-50"
                  >
                    Transmitir agora
                  </button>
                )}
              </div>
            </li>
          ))}
        </ul>
      )}
    </Card>
  );
}
