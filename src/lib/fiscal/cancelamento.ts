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
