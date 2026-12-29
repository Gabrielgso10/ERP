import type { Json } from "./emissor";

const NS = "http://www.portalfiscal.inf.br/nfe";

/** O que foi e o que voltou da SEFAZ no cancelamento, como texto. */
export type Troca = { enviado: string; recebido: string };

/**
 * Cancela pela biblioteca e guarda a troca com a SEFAZ. A biblioteca devolve só um resumo em JSON, sem o
 * evento assinado, e grava todos os retornos no mesmo arquivo. O transporte é o deste cliente, criado
 * para um único pedido, e volta ao original no fim.
 */
export async function cancelarComTroca(cliente: Json, evento: Json): Promise<Json> {
  const http = cliente.axios;
  let troca: Troca | undefined;
  cliente.axios = {
    post: async (url: string, dados: unknown, opcoes: unknown) => {
      const resposta = await http.post(url, dados, opcoes);
      troca = { enviado: String(dados), recebido: String(resposta.data ?? "") };
      return resposta;
    },
  };
  try {
    return { ...(await cliente.NFCE_Cancelamento(evento)), troca };
  } finally {
    cliente.axios = http;
  }
}

function unico(xml: string, nome: string): string | null {
  const achados = xml.match(new RegExp(`<${nome}[\\s>][\\s\\S]*?</${nome}>`, "g"));
  return achados?.length === 1 ? achados[0] : null;
}

/**
 * Comprovante do cancelamento (procEventoNFe): o evento assinado mais o registro da SEFAZ, como foram e
 * como vieram. Se algo não for desta nota e deste protocolo, devolve null: o cancelamento vale do mesmo
 * jeito, e quem mostra a nota usa faltaCancelamento para avisar.
 */
export function xmlCancelamento(
  troca: Troca | undefined,
  pedido: { chave: string; ambiente: number; autorizacao: string; protocolo: string },
): string | null {
  if (!troca) return null;
  const evento = unico(troca.enviado, "evento");
  const retorno = unico(troca.recebido, "retEvento");
  if (!evento || !retorno) return null;
  const comuns = [`<tpAmb>${pedido.ambiente}</tpAmb>`, `<chNFe>${pedido.chave}</chNFe>`];
  const eventoServe = [...comuns, `Id="ID110111${pedido.chave}01"`, `<nProt>${pedido.autorizacao}</nProt>`, "<SignatureValue>"].every((t) => evento.includes(t));
  const retornoServe = [...comuns, "<tpEvento>110111</tpEvento>", "<cStat>135</cStat>", `<nProt>${pedido.protocolo}</nProt>`].every((t) => retorno.includes(t));
  if (!eventoServe || !retornoServe) return null;
  return `<?xml version="1.0" encoding="UTF-8"?><procEventoNFe versao="1.00" xmlns="${NS}">${evento}${retorno}</procEventoNFe>`;
}

export function xmlDoCancelamento(cancelEvent: unknown): string | null {
  const xml = (cancelEvent as { xml?: unknown } | null)?.xml;
  return typeof xml === "string" && xml ? xml : null;
}

/** NFC-e cancelada sem o comprovante guardado: conferida à mão, anterior a este registro ou retorno incompleto. */
export function faltaCancelamento(d: { kind: string; status: string; environment: string; cancelEvent: unknown }): boolean {
  return d.kind === "nfce" && d.status === "cancelado" && d.environment !== "simulacao" && !xmlDoCancelamento(d.cancelEvent);
}

export const FALTA_CANCELAMENTO =
  "O XML do cancelamento não está guardado. A nota continua cancelada. Baixe o evento no portal da SEFAZ e guarde por 5 anos.";
