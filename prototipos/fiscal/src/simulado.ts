// Provedor simulado: permite desenvolver o PDV/agenda sem credenciais.
import type { ResultadoEmissao, Servico, Venda } from "./modelos.ts";
import { type ProvedorFiscal, validarJustificativa } from "./provedor.ts";

export class ProvedorSimulado implements ProvedorFiscal {
  readonly docs = new Map<string, ResultadoEmissao>();
  private numero = 0;

  private autorizar(ref: string): ResultadoEmissao {
    const existente = this.docs.get(ref); // idempotente, como a Focus com o mesmo ref
    if (existente) return existente;
    const r: ResultadoEmissao = {
      referencia: ref, status: "autorizado", numero: String(++this.numero),
      mensagem: "Autorizado (simulado)", bruto: {},
    };
    this.docs.set(ref, r);
    return r;
  }

  private consultar(ref: string): ResultadoEmissao {
    const r = this.docs.get(ref);
    if (!r) throw new Error(`Documento ${ref} não encontrado.`);
    return r;
  }

  private cancelar(ref: string, justificativa: string): ResultadoEmissao {
    validarJustificativa(justificativa);
    const r = this.consultar(ref);
    r.status = "cancelado";
    return r;
  }

  async emitirNfce(v: Venda) { return this.autorizar(v.referencia); }
  async consultarNfce(ref: string) { return this.consultar(ref); }
  async cancelarNfce(ref: string, j: string) { return this.cancelar(ref, j); }
  async emitirNfse(s: Servico) { return this.autorizar(s.referencia); }
  async consultarNfse(ref: string) { return this.consultar(ref); }
  async cancelarNfse(ref: string, j: string) { return this.cancelar(ref, j); }
}
