/** Estado do comprovante de cancelamento da NFC-e. Quem monta e confere é server/fiscal/comprovante-cancelamento. */
const INICIO = '<?xml version="1.0" encoding="UTF-8"?><procEventoNFe versao="1.00" xmlns="http://www.portalfiscal.inf.br/nfe"><evento ';
const FIM = "</retEvento></procEventoNFe>";

type Nota = { kind: string; status: string; environment: string; accessKey: string | null; cancelEvent: unknown };

const cancelada = (d: Nota) => d.kind === "nfce" && d.status === "cancelado" && d.environment !== "simulacao";

/**
 * O comprovante guardado desta nota, ou null. Tela, download, planilha e ZIP usam esta mesma resposta: o
 * que não for um texto montado pelo sistema para esta chave conta como falta, nunca como arquivo.
 */
export function xmlDoCancelamento(d: Nota): string | null {
  const xml = cancelada(d) ? (d.cancelEvent as { xml?: unknown } | null)?.xml : null;
  if (typeof xml !== "string" || !xml.startsWith(INICIO) || !xml.endsWith(FIM)) return null;
  return d.accessKey && xml.includes(`Id="ID110111${d.accessKey}01"`) ? xml : null;
}

/** NFC-e cancelada sem o comprovante guardado: conferida à mão, anterior a este registro ou retorno que não confere. */
export const faltaCancelamento = (d: Nota) => cancelada(d) && !xmlDoCancelamento(d);

export const FALTA_CANCELAMENTO =
  "O XML do cancelamento não está guardado. A nota continua cancelada. Baixe o evento no portal da SEFAZ e guarde por 5 anos.";
