"""Contrato que todo provedor de emissão fiscal precisa cumprir."""
from __future__ import annotations

from abc import ABC, abstractmethod

from .modelos import ResultadoEmissao, Servico, Venda


class ErroProvedor(Exception):
    def __init__(self, mensagem: str, status_http: int | None = None, bruto: object = None):
        super().__init__(mensagem)
        self.status_http = status_http
        self.bruto = bruto


class ProvedorFiscal(ABC):
    @abstractmethod
    def emitir_nfce(self, venda: Venda) -> ResultadoEmissao: ...

    @abstractmethod
    def consultar_nfce(self, referencia: str) -> ResultadoEmissao: ...

    @abstractmethod
    def cancelar_nfce(self, referencia: str, justificativa: str) -> ResultadoEmissao: ...

    @abstractmethod
    def emitir_nfse(self, servico: Servico) -> ResultadoEmissao: ...

    @abstractmethod
    def consultar_nfse(self, referencia: str) -> ResultadoEmissao: ...

    @abstractmethod
    def cancelar_nfse(self, referencia: str, justificativa: str) -> ResultadoEmissao: ...


def validar_justificativa(justificativa: str) -> str:
    j = justificativa.strip()
    if not 15 <= len(j) <= 255:
        raise ValueError("A justificativa de cancelamento precisa ter de 15 a 255 caracteres.")
    return j
