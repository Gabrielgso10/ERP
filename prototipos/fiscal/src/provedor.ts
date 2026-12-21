import type { ResultadoEmissao, Servico, Venda } from "./modelos.ts";

/** Contrato que todo provedor de emissão fiscal precisa cumprir. */
export interface ProvedorFiscal {
  emitirNfce(venda: Venda): Promise<ResultadoEmissao>;
  consultarNfce(referencia: string): Promise<ResultadoEmissao>;
  cancelarNfce(referencia: string, justificativa: string): Promise<ResultadoEmissao>;
  emitirNfse(servico: Servico): Promise<ResultadoEmissao>;
  consultarNfse(referencia: string): Promise<ResultadoEmissao>;
  cancelarNfse(referencia: string, justificativa: string): Promise<ResultadoEmissao>;
}

export class ErroProvedor extends Error {
  statusHttp?: number;
  bruto?: unknown;
  constructor(mensagem: string, statusHttp?: number, bruto?: unknown) {
    super(mensagem);
    this.name = "ErroProvedor";
    this.statusHttp = statusHttp;
    this.bruto = bruto;
  }
}

export function validarJustificativa(justificativa: string): string {
  const j = justificativa.trim();
  if (j.length < 15 || j.length > 255) {
    throw new Error("A justificativa de cancelamento precisa ter de 15 a 255 caracteres.");
  }
  return j;
}
