import base64
import json
import sys
import unittest
from datetime import date, datetime
from decimal import Decimal
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from emissor_fiscal import (  # noqa: E402
    Emitente, ErroProvedor, FocusNFe, FormaPagamento, ItemVenda, Pagamento,
    ProvedorSimulado, Servico, StatusDocumento, Tomador, Venda,
)


class FakeHTTP:
    def __init__(self, respostas):
        self.respostas = list(respostas)
        self.chamadas = []

    def __call__(self, metodo, url, cabecalhos, corpo):
        self.chamadas.append((metodo, url, cabecalhos, json.loads(corpo) if corpo else None))
        status, body = self.respostas.pop(0)
        return status, json.dumps(body).encode()


EMIT = Emitente(cnpj="12.345.678/0001-95", codigo_municipio_ibge="3550308")


def venda():
    return Venda(
        referencia="v1", emitente=EMIT,
        itens=[ItemVenda("P", "PAO", "19059090", Decimal("0.5"), "KG", Decimal("18.90")),
               ItemVenda("C", "CAFE", "21011110", Decimal("2"), "UN", Decimal("5.00"))],
        pagamentos=[Pagamento(FormaPagamento.DINHEIRO, Decimal("20.00"))],
        desconto=Decimal("0.45"),
        data_emissao=datetime(2026, 12, 17, 10, 0, 0),
    )


def servico(**kw):
    base = dict(referencia="s1", emitente=EMIT, tomador=Tomador("Ana", cpf="123.456.789-09"),
                descricao="Corte", valor=Decimal("45"), codigo_tributacao_nacional="060101",
                data_competencia=date(2026, 12, 17), data_emissao=datetime(2026, 12, 17, 10))
    base.update(kw)
    return Servico(**base)


class TestNFCe(unittest.TestCase):
    def test_payload_e_autorizacao(self):
        http = FakeHTTP([(201, {"status": "autorizado", "numero": "12", "chave_nfe": "NFe35...",
                                "caminho_danfe": "/notas_fiscais_consumidor/NFe35.html"})])
        r = FocusNFe("tok", transporte=http).emitir_nfce(venda())
        metodo, url, cab, corpo = http.chamadas[0]
        self.assertEqual(metodo, "POST")
        self.assertEqual(url, "https://homologacao.focusnfe.com.br/v2/nfce?ref=v1")
        self.assertEqual(cab["Authorization"], "Basic " + base64.b64encode(b"tok:").decode())
        self.assertEqual(corpo["cnpj_emitente"], "12345678000195")
        self.assertEqual(corpo["valor_produtos"], "19.45")
        self.assertEqual(corpo["valor_total"], "19.00")
        self.assertEqual(corpo["items"][0]["valor_bruto"], "9.45")
        self.assertEqual(corpo["items"][1]["numero_item"], 2)
        self.assertEqual(corpo["formas_pagamento"], [{"forma_pagamento": "01", "valor_pagamento": "20.00"}])
        self.assertNotIn("cpf_destinatario", corpo)
        self.assertEqual(r.status, StatusDocumento.AUTORIZADO)
        self.assertEqual(r.url_danfe, "https://homologacao.focusnfe.com.br/notas_fiscais_consumidor/NFe35.html")

    def test_rejeicao_sefaz(self):
        http = FakeHTTP([(422, {"status": "erro_autorizacao", "mensagem_sefaz": "Rejeicao: NCM inexistente"})])
        r = FocusNFe("tok", transporte=http).emitir_nfce(venda())
        self.assertEqual(r.status, StatusDocumento.REJEITADO)
        self.assertIn("NCM", r.mensagem)

    def test_token_invalido_vira_excecao(self):
        http = FakeHTTP([(403, {"codigo": "permissao_negada", "mensagem": "Token inválido"})])
        with self.assertRaises(ErroProvedor) as ctx:
            FocusNFe("x", transporte=http).consultar_nfce("v1")
        self.assertEqual(ctx.exception.status_http, 403)

    def test_pagamento_insuficiente(self):
        v = venda(); v.pagamentos = [Pagamento(FormaPagamento.PIX, Decimal("1"))]
        with self.assertRaises(ValueError):
            FocusNFe("tok", transporte=FakeHTTP([])).emitir_nfce(v)

    def test_cancelamento_exige_justificativa(self):
        with self.assertRaises(ValueError):
            FocusNFe("tok", transporte=FakeHTTP([])).cancelar_nfce("v1", "curta")
        http = FakeHTTP([(200, {"status": "cancelado"})])
        r = FocusNFe("tok", transporte=http).cancelar_nfce("v1", "Cliente desistiu da compra")
        self.assertEqual(http.chamadas[0][0], "DELETE")
        self.assertEqual(r.status, StatusDocumento.CANCELADO)


class TestNFSeNacional(unittest.TestCase):
    def test_payload_e_fluxo_assincrono(self):
        http = FakeHTTP([(202, {"status": "processando_autorizacao"}),
                         (200, {"status": "autorizado", "numero": 7, "codigo_verificacao": "ABC",
                                "url_danfse": "https://exemplo/danfse.pdf"})])
        f = FocusNFe("tok", transporte=http)
        self.assertEqual(f.emitir_nfse(servico()).status, StatusDocumento.PROCESSANDO)
        r = f.consultar_nfse("s1")
        _, url, _, corpo = http.chamadas[0]
        self.assertEqual(url, "https://homologacao.focusnfe.com.br/v2/nfsen?ref=s1")
        self.assertEqual(corpo["cpf_tomador"], "12345678909")
        self.assertEqual(corpo["valor_servico"], "45.00")
        self.assertEqual(corpo["codigo_tributacao_nacional_iss"], "060101")
        self.assertNotIn("inscricao_municipal_prestador", corpo)
        self.assertEqual(http.chamadas[1][1], "https://homologacao.focusnfe.com.br/v2/nfsen/s1")
        self.assertEqual((r.status, r.numero, r.chave), (StatusDocumento.AUTORIZADO, "7", "ABC"))

    def test_sem_tomador(self):
        corpo = FocusNFe.montar_nfse_nacional(servico(tomador=None))
        self.assertNotIn("razao_social_tomador", corpo)

    def test_exige_municipio(self):
        with self.assertRaises(ValueError):
            FocusNFe("tok", transporte=FakeHTTP([])).emitir_nfse(servico(emitente=Emitente(cnpj="1")))


class TestSimulado(unittest.TestCase):
    def test_idempotente(self):
        p = ProvedorSimulado()
        a = p.emitir_nfce(venda()); b = p.emitir_nfce(venda())
        self.assertEqual(a.numero, b.numero)
        self.assertEqual(p.cancelar_nfce("v1", "Cliente desistiu da compra").status, StatusDocumento.CANCELADO)


if __name__ == "__main__":
    unittest.main()
