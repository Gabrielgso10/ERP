"""Modelos de domínio do ERP, independentes do provedor fiscal.

O ERP só conhece estas classes. Cada provedor (Focus NFe, Nuvem Fiscal, ...)
traduz esses modelos para o JSON da sua API. Assim dá para trocar de provedor
sem mexer no restante do sistema.
"""
from __future__ import annotations

from dataclasses import dataclass, field
from datetime import date, datetime
from decimal import Decimal
from enum import Enum
from typing import Optional


class Ambiente(str, Enum):
    HOMOLOGACAO = "homologacao"
    PRODUCAO = "producao"


class StatusDocumento(str, Enum):
    PROCESSANDO = "processando"
    AUTORIZADO = "autorizado"
    REJEITADO = "rejeitado"
    CANCELADO = "cancelado"
    ERRO = "erro"


class FormaPagamento(str, Enum):
    # Códigos tPag da NF-e/NFC-e
    DINHEIRO = "01"
    CARTAO_CREDITO = "03"
    CARTAO_DEBITO = "04"
    PIX = "17"
    OUTROS = "99"


@dataclass
class Emitente:
    cnpj: str
    inscricao_municipal: Optional[str] = None
    codigo_municipio_ibge: Optional[str] = None  # ex.: "4314902" (Porto Alegre)
    # 1 = Simples Nacional, 2 = Simples excesso, 3 = Regime normal (CRT)
    regime_tributario: int = 1
    # NFS-e nacional (opSimpNac): 1 = não optante, 2 = MEI, 3 = ME/EPP
    opcao_simples_nacional: int = 3


@dataclass
class ItemVenda:
    codigo: str
    descricao: str
    ncm: str
    quantidade: Decimal
    unidade: str
    valor_unitario: Decimal
    cfop: str = "5102"
    # CSOSN 102 = Simples Nacional sem permissão de crédito (caso comum)
    icms_situacao_tributaria: str = "102"
    icms_origem: int = 0

    @property
    def valor_total(self) -> Decimal:
        return (self.quantidade * self.valor_unitario).quantize(Decimal("0.01"))


@dataclass
class Pagamento:
    forma: FormaPagamento
    valor: Decimal


@dataclass
class Venda:
    """Venda de balcão (ex.: padaria) que vira NFC-e."""

    referencia: str  # id único da venda no ERP (idempotência no provedor)
    emitente: Emitente
    itens: list[ItemVenda]
    pagamentos: list[Pagamento]
    cpf_consumidor: Optional[str] = None
    nome_consumidor: Optional[str] = None
    desconto: Decimal = Decimal("0.00")
    data_emissao: datetime = field(default_factory=datetime.now)

    @property
    def valor_produtos(self) -> Decimal:
        return sum((i.valor_total for i in self.itens), Decimal("0.00"))

    @property
    def valor_total(self) -> Decimal:
        return self.valor_produtos - self.desconto


@dataclass
class Tomador:
    nome: str
    cpf: Optional[str] = None
    cnpj: Optional[str] = None
    email: Optional[str] = None


@dataclass
class Servico:
    """Atendimento (ex.: corte no salão) que vira NFS-e no padrão nacional."""

    referencia: str
    emitente: Emitente
    tomador: Optional[Tomador]
    descricao: str
    valor: Decimal
    # cTribNac: código de tributação nacional (LC 116). Ex.: item 6.01
    # (barbearia, cabeleireiros...). CONFIRMAR com o contador de cada cliente.
    codigo_tributacao_nacional: str
    codigo_nbs: Optional[str] = None
    codigo_tributacao_municipal: Optional[str] = None
    aliquota_iss: Optional[Decimal] = None
    data_competencia: date = field(default_factory=date.today)
    data_emissao: datetime = field(default_factory=datetime.now)


@dataclass
class ResultadoEmissao:
    referencia: str
    status: StatusDocumento
    numero: Optional[str] = None
    chave: Optional[str] = None
    url_danfe: Optional[str] = None
    url_xml: Optional[str] = None
    mensagem: Optional[str] = None
    bruto: dict = field(default_factory=dict)
