type Pedido = { lote: number; ambiente: number; chave: string };

function objeto(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === "object" && !Array.isArray(value);
}

// NFeWizard retorna response[] com o conteúdo de retEnvEvento. O resumo xMotivos
// não traz identificação suficiente. Um único pedido só admite um único retorno.
export function protocoloCancelamento(value: unknown, pedido: Pedido): string | null {
  if (!objeto(value) || !Array.isArray(value.response) || value.response.length !== 1) return null;
  const lote: unknown = value.response[0];
  if (!objeto(lote) || lote.cStat !== "128" || lote.idLote !== String(pedido.lote) ||
      lote.tpAmb !== String(pedido.ambiente)) return null;
  const eventos = Array.isArray(lote.retEvento) ? lote.retEvento : [lote.retEvento];
  if (eventos.length !== 1 || !objeto(eventos[0])) return null;
  const evento = eventos[0].infEvento;
  if (!objeto(evento) || evento.cStat !== "135" || evento.tpAmb !== String(pedido.ambiente) ||
      evento.chNFe !== pedido.chave || evento.tpEvento !== "110111" || evento.nSeqEvento !== "1" ||
      typeof evento.nProt !== "string" || !/^[123]\d{14}(?:\d{2})?$/.test(evento.nProt)) return null;
  return evento.nProt;
}

/**
 * Recusa explícita do evento: lote 128 processado, um único retorno da mesma chave e tipo, com cStat de
 * rejeição. Só nesse caso a tentativa é liberada para nova ação; 135/136/155/573, formatos estranhos ou
 * retorno vazio continuam sem confirmação.
 */
export function recusaCancelamento(value: unknown, pedido: Pedido): { cStat: string; motivo: string } | null {
  if (!objeto(value) || !Array.isArray(value.response) || value.response.length !== 1) return null;
  const lote: unknown = value.response[0];
  if (!objeto(lote) || lote.cStat !== "128" || lote.idLote !== String(pedido.lote) || lote.tpAmb !== String(pedido.ambiente)) return null;
  const eventos = Array.isArray(lote.retEvento) ? lote.retEvento : [lote.retEvento];
  if (eventos.length !== 1 || !objeto(eventos[0])) return null;
  const evento = eventos[0].infEvento;
  if (!objeto(evento) || evento.tpAmb !== String(pedido.ambiente) || evento.tpEvento !== "110111") return null;
  if (evento.chNFe !== undefined && evento.chNFe !== pedido.chave) return null;
  const cStat = typeof evento.cStat === "string" ? evento.cStat : "";
  // 573 (duplicidade de evento) indica que um cancelamento já existe: não é recusa, fica para conferir.
  if (!/^\d{3}$/.test(cStat) || ["135", "136", "155", "573"].includes(cStat)) return null;
  return { cStat, motivo: typeof evento.xMotivo === "string" ? evento.xMotivo.slice(0, 300) : "" };
}
