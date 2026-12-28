import { z } from "zod";
import { digitoChave } from "./emissor";

// MOC NFeConsultaProtocolo, EP01–05 e ER01–10. Dados do documento local,
// nunca parâmetros livres do navegador. O transporte autenticado ainda não existe.
const ambiente = z.enum(["1", "2"]);
const chave = z.string().regex(/^\d{6}[0-9A-Z]{12}\d{2}65\d{22}$/).refine((s) => s[43] === digitoChave(s.slice(0, 43)));
const protocolo = z.string().regex(/^[123]\d{14}(?:\d{2})?$/);
const local = z.object({
  tpAmb: ambiente,
  chNFe: chave,
  cnpj: z.string().regex(/^[0-9A-Z]{12}\d{2}$/),
  protocoloAutorizacao: protocolo.nullable(),
  cancelamentoPendente: z.boolean(),
}).refine((d) => d.chNFe.slice(6, 20) === d.cnpj);

export type DocumentoConsulta = z.input<typeof local>;

export function pedidoConsulta(doc: DocumentoConsulta) {
  const valid = local.safeParse(doc);
  if (!valid.success) return null;
  return { versao: "4.00", tpAmb: valid.data.tpAmb, xServ: "CONSULTAR", chNFe: valid.data.chNFe };
}

const vinculo = z.object({ tpAmb: ambiente, chNFe: chave });
const evento = vinculo.extend({ tpEvento: z.literal("110111"), nSeqEvento: z.literal("1") });
const cancelamento = z.object({
  evento: z.object({ infEvento: evento.extend({
    CNPJ: z.string(), detEvento: z.object({ nProt: protocolo }),
  }) }),
  retEvento: z.object({ infEvento: evento.extend({ cStat: z.literal("135"), nProt: protocolo }) }),
});
const retorno = vinculo.extend({
  cStat: z.enum(["100", "101"]),
  cUF: z.string().regex(/^\d{2}$/),
  protNFe: z.object({ infProt: vinculo.extend({ cStat: z.literal("100"), nProt: protocolo }) }),
  // Formatos legados e múltiplos eventos ficam para conferência.
  retCancNFe: z.never().optional(),
  procEventoNFe: z.union([cancelamento, z.tuple([cancelamento])]).optional(),
});

type Evidencia =
  | { tipo: "inconclusiva" }
  | { tipo: "autorizacao"; protocolo: string }
  | { tipo: "cancelamento"; protocolo: string; protocoloEvento: string };

/** Examina o conteúdo de retConsSitNFe já extraído e normalizado (campos em texto).
 * Não autentica a origem, não grava estado e nunca conclui que um número está livre. */
export function avaliarConsulta(doc: DocumentoConsulta, resposta: unknown): Evidencia {
  const pendente = { tipo: "inconclusiva" } as const;
  if (!pedidoConsulta(doc)) return pendente;
  const parsed = retorno.safeParse(resposta);
  if (!parsed.success) return pendente;
  const r = parsed.data;
  const confere = (v: z.infer<typeof vinculo>) => v.tpAmb === doc.tpAmb && v.chNFe === doc.chNFe;
  const auth = r.protNFe.infProt;
  if (!confere(r) || !confere(auth) || r.cUF !== doc.chNFe.slice(0, 2) ||
      (doc.protocoloAutorizacao && auth.nProt !== doc.protocoloAutorizacao)) return pendente;

  const proc = Array.isArray(r.procEventoNFe) ? r.procEventoNFe[0] : r.procEventoNFe;
  if (r.cStat === "100") {
    if (proc || doc.cancelamentoPendente) return pendente;
    return { tipo: "autorizacao", protocolo: auth.nProt };
  }
  if (!proc) return pendente;
  const envio = proc.evento.infEvento;
  const recibo = proc.retEvento.infEvento;
  if (!confere(envio) || !confere(recibo) || envio.CNPJ !== doc.cnpj ||
      envio.detEvento.nProt !== auth.nProt || recibo.nProt === auth.nProt) return pendente;
  return { tipo: "cancelamento", protocolo: auth.nProt, protocoloEvento: recibo.nProt };
}
