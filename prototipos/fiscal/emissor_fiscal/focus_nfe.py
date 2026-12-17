"""Cliente da API Focus NFe (v2) para NFC-e e NFS-e no padrão nacional.

Documentação: https://doc.focusnfe.com.br
- Homologação: https://homologacao.focusnfe.com.br
- Produção:    https://api.focusnfe.com.br
- Autenticação: HTTP Basic, com o token da empresa como usuário e senha vazia.
- NFC-e:            POST /v2/nfce?ref=REF   (resposta síncrona)
- NFS-e nacional:   POST /v2/nfsen?ref=REF  (assíncrona: consultar depois)

Só usa a biblioteca padrão do Python, para não amarrar a stack do ERP.
"""
from __future__ import annotations

import base64
import json
import urllib.error
import urllib.request
from decimal import Decimal
from typing import Callable, Optional

from .modelos import (
    Ambiente,
    ResultadoEmissao,
    Servico,
    StatusDocumento,
    Venda,
)
from .provedor import ErroProvedor, ProvedorFiscal, validar_justificativa

URLS = {
    Ambiente.HOMOLOGACAO: "https://homologacao.focusnfe.com.br",
    Ambiente.PRODUCAO: "https://api.focusnfe.com.br",
}

# Transporte injetável: (método, url, cabeçalhos, corpo) -> (status_http, corpo)
Transporte = Callable[[str, str, dict, Optional[bytes]], tuple[int, bytes]]


def _transporte_urllib(metodo: str, url: str, cabecalhos: dict, corpo: Optional[bytes]) -> tuple[int, bytes]:
    req = urllib.request.Request(url, data=corpo, headers=cabecalhos, method=metodo)
    try:
        with urllib.request.urlopen(req, timeout=60) as resp:
            return resp.status, resp.read()
    except urllib.error.HTTPError as e:
        return e.code, e.read()


def _dinheiro(v: Decimal) -> str:
    return str(Decimal(v).quantize(Decimal("0.01")))


def _so_digitos(v: Optional[str]) -> Optional[str]:
    return "".join(c for c in v if c.isdigit()) if v else v


_STATUS = {
    "autorizado": StatusDocumento.AUTORIZADO,
    "processando_autorizacao": StatusDocumento.PROCESSANDO,
    "erro_autorizacao": StatusDocumento.REJEITADO,
    "denegado": StatusDocumento.REJEITADO,
    "cancelado": StatusDocumento.CANCELADO,
}


class FocusNFe(ProvedorFiscal):
    def __init__(self, token: str, ambiente: Ambiente = Ambiente.HOMOLOGACAO,
                 transporte: Transporte = _transporte_urllib):
        if not token:
            raise ValueError("Token da Focus NFe não informado.")
        self.token = token
        self.ambiente = ambiente
        self.base = URLS[ambiente]
        self._transporte = transporte

    # ------------------------------------------------------------------ HTTP
    def _req(self, metodo: str, caminho: str, corpo: Optional[dict] = None) -> dict:
        auth = base64.b64encode(f"{self.token}:".encode()).decode()
        cabecalhos = {"Authorization": f"Basic {auth}", "Accept": "application/json"}
        dados = None
        if corpo is not None:
            dados = json.dumps(corpo, ensure_ascii=False).encode("utf-8")
            cabecalhos["Content-Type"] = "application/json"
        status, bruto = self._transporte(metodo, self.base + caminho, cabecalhos, dados)
        try:
            resposta = json.loads(bruto.decode("utf-8")) if bruto else {}
        except ValueError:
            resposta = {"mensagem": bruto.decode("utf-8", "replace")}
        if status >= 400 and status != 422:
            # 422 traz o documento com status de erro; os demais são falha de chamada
            raise ErroProvedor(
                f"Focus NFe HTTP {status}: {resposta.get('codigo', '')} {resposta.get('mensagem', '')}".strip(),
                status, resposta)
        return resposta

    def _resultado(self, referencia: str, r: dict) -> ResultadoEmissao:
        status = _STATUS.get(r.get("status", ""), StatusDocumento.ERRO)
        def url(c):
            return (self.base + c) if c and c.startswith("/") else c
        return ResultadoEmissao(
            referencia=referencia,
            status=status,
            numero=str(r["numero"]) if r.get("numero") is not None else None,
            chave=r.get("chave_nfe") or r.get("codigo_verificacao"),
            url_danfe=url(r.get("caminho_danfe") or r.get("url_danfse") or r.get("url")),
            url_xml=url(r.get("caminho_xml_nota_fiscal")),
            mensagem=r.get("mensagem_sefaz") or r.get("mensagem")
                     or "; ".join(e.get("mensagem", "") for e in r.get("erros", []) or []) or None,
            bruto=r,
        )

    # ----------------------------------------------------------------- NFC-e
    @staticmethod
    def montar_nfce(venda: Venda) -> dict:
        itens = []
        for n, i in enumerate(venda.itens, start=1):
            itens.append({
                "numero_item": n,
                "codigo_produto": i.codigo,
                "descricao": i.descricao,
                "codigo_ncm": i.ncm,
                "cfop": i.cfop,
                "unidade_comercial": i.unidade,
                "quantidade_comercial": str(i.quantidade),
                "valor_unitario_comercial": _dinheiro(i.valor_unitario),
                "unidade_tributavel": i.unidade,
                "quantidade_tributavel": str(i.quantidade),
                "valor_unitario_tributavel": _dinheiro(i.valor_unitario),
                "valor_bruto": _dinheiro(i.valor_total),
                "icms_origem": i.icms_origem,
                "icms_situacao_tributaria": i.icms_situacao_tributaria,
            })
        corpo = {
            "cnpj_emitente": _so_digitos(venda.emitente.cnpj),
            "data_emissao": venda.data_emissao.isoformat(timespec="seconds"),
            "natureza_operacao": "Venda ao consumidor",
            "tipo_documento": 1,
            "finalidade_emissao": 1,
            "consumidor_final": 1,
            "presenca_comprador": 1,  # operação presencial
            "modalidade_frete": 9,     # sem frete
            "local_destino": 1,
            "valor_produtos": _dinheiro(venda.valor_produtos),
            "valor_desconto": _dinheiro(venda.desconto),
            "valor_total": _dinheiro(venda.valor_total),
            "items": itens,
            "formas_pagamento": [
                {"forma_pagamento": p.forma.value, "valor_pagamento": _dinheiro(p.valor)}
                for p in venda.pagamentos
            ],
        }
        if venda.cpf_consumidor:
            corpo["cpf_destinatario"] = _so_digitos(venda.cpf_consumidor)
            if venda.nome_consumidor:
                corpo["nome_destinatario"] = venda.nome_consumidor
        return corpo

    def emitir_nfce(self, venda: Venda) -> ResultadoEmissao:
        pago = sum((p.valor for p in venda.pagamentos), Decimal("0"))
        if pago < venda.valor_total:
            raise ValueError(f"Pagamentos ({pago}) menores que o total da venda ({venda.valor_total}).")
        r = self._req("POST", f"/v2/nfce?ref={venda.referencia}", self.montar_nfce(venda))
        return self._resultado(venda.referencia, r)

    def consultar_nfce(self, referencia: str) -> ResultadoEmissao:
        return self._resultado(referencia, self._req("GET", f"/v2/nfce/{referencia}"))

    def cancelar_nfce(self, referencia: str, justificativa: str) -> ResultadoEmissao:
        r = self._req("DELETE", f"/v2/nfce/{referencia}",
                      {"justificativa": validar_justificativa(justificativa)})
        return self._resultado(referencia, r)

    # ------------------------------------------------------- NFS-e nacional
    @staticmethod
    def montar_nfse_nacional(s: Servico) -> dict:
        e = s.emitente
        corpo = {
            "data_emissao": s.data_emissao.isoformat(timespec="seconds"),
            "data_competencia": s.data_competencia.isoformat(),
            "codigo_municipio_emissora": e.codigo_municipio_ibge,
            "cnpj_prestador": _so_digitos(e.cnpj),
            "codigo_opcao_simples_nacional": e.opcao_simples_nacional,
            "regime_especial_tributacao": 0,
            "codigo_municipio_prestacao": e.codigo_municipio_ibge,
            "codigo_tributacao_nacional_iss": s.codigo_tributacao_nacional,
            "descricao_servico": s.descricao,
            "valor_servico": _dinheiro(s.valor),
            "tributacao_iss": 1,       # operação tributável
            "tipo_retencao_iss": 1,    # ISS não retido
        }
        # Omitir a IM quando o município não a cadastrou no emissor nacional
        if e.inscricao_municipal:
            corpo["inscricao_municipal_prestador"] = e.inscricao_municipal
        if s.codigo_nbs:
            corpo["codigo_nbs"] = s.codigo_nbs
        if s.codigo_tributacao_municipal:
            corpo["codigo_tributacao_municipal_iss"] = s.codigo_tributacao_municipal
        if s.aliquota_iss is not None:
            corpo["aliquota_iss"] = _dinheiro(s.aliquota_iss)
        t = s.tomador
        if t:
            if t.cnpj:
                corpo["cnpj_tomador"] = _so_digitos(t.cnpj)
            elif t.cpf:
                corpo["cpf_tomador"] = _so_digitos(t.cpf)
            corpo["razao_social_tomador"] = t.nome
            if t.email:
                corpo["email_tomador"] = t.email
        return corpo

    def emitir_nfse(self, servico: Servico) -> ResultadoEmissao:
        if not servico.emitente.codigo_municipio_ibge:
            raise ValueError("Informe o código IBGE do município do prestador.")
        r = self._req("POST", f"/v2/nfsen?ref={servico.referencia}", self.montar_nfse_nacional(servico))
        return self._resultado(servico.referencia, r)

    def consultar_nfse(self, referencia: str) -> ResultadoEmissao:
        return self._resultado(referencia, self._req("GET", f"/v2/nfsen/{referencia}"))

    def cancelar_nfse(self, referencia: str, justificativa: str) -> ResultadoEmissao:
        r = self._req("DELETE", f"/v2/nfsen/{referencia}",
                      {"justificativa": validar_justificativa(justificativa)})
        return self._resultado(referencia, r)
