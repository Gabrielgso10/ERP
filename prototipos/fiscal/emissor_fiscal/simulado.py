"""Provedor simulado: permite desenvolver o PDV/agenda sem credenciais."""
from __future__ import annotations

from .modelos import ResultadoEmissao, Servico, StatusDocumento, Venda
from .provedor import ProvedorFiscal, validar_justificativa


class ProvedorSimulado(ProvedorFiscal):
    def __init__(self):
        self.docs: dict[str, ResultadoEmissao] = {}
        self._numero = 0

    def _autorizar(self, ref: str) -> ResultadoEmissao:
        if ref in self.docs:  # idempotente, como a Focus NFe com o mesmo ref
            return self.docs[ref]
        self._numero += 1
        r = ResultadoEmissao(referencia=ref, status=StatusDocumento.AUTORIZADO,
                             numero=str(self._numero), mensagem="Autorizado (simulado)")
        self.docs[ref] = r
        return r

    def _cancelar(self, ref: str, justificativa: str) -> ResultadoEmissao:
        validar_justificativa(justificativa)
        r = self.docs[ref]
        r.status = StatusDocumento.CANCELADO
        return r

    def emitir_nfce(self, venda: Venda): return self._autorizar(venda.referencia)
    def consultar_nfce(self, referencia): return self.docs[referencia]
    def cancelar_nfce(self, referencia, justificativa): return self._cancelar(referencia, justificativa)
    def emitir_nfse(self, servico: Servico): return self._autorizar(servico.referencia)
    def consultar_nfse(self, referencia): return self.docs[referencia]
    def cancelar_nfse(self, referencia, justificativa): return self._cancelar(referencia, justificativa)
