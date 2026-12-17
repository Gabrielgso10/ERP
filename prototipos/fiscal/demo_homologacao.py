"""Emite uma NFC-e (padaria) e uma NFS-e nacional (salão) em HOMOLOGAÇÃO.

Sem credenciais, roda com o provedor simulado:
    python demo_homologacao.py

Com a Focus NFe (homologação, sem valor fiscal):
    export FOCUS_TOKEN_HOMOLOGACAO=...   # token de homologação da empresa
    export CNPJ_EMITENTE=...             # CNPJ com certificado A1 já enviado à Focus
    export MUNICIPIO_IBGE=...            # ex.: 3550308 (São Paulo)
    python demo_homologacao.py --focus
"""
import os
import sys
import time
import uuid
from decimal import Decimal

from emissor_fiscal import (
    Ambiente, Emitente, FocusNFe, FormaPagamento, ItemVenda, Pagamento,
    ProvedorSimulado, Servico, StatusDocumento, Tomador, Venda,
)


def main() -> int:
    if "--focus" in sys.argv:
        token = os.environ.get("FOCUS_TOKEN_HOMOLOGACAO")
        if not token:
            print("Defina FOCUS_TOKEN_HOMOLOGACAO."); return 2
        provedor = FocusNFe(token, Ambiente.HOMOLOGACAO)  # nunca produção aqui
    else:
        provedor = ProvedorSimulado()

    emitente = Emitente(
        cnpj=os.environ.get("CNPJ_EMITENTE", "00000000000191"),
        codigo_municipio_ibge=os.environ.get("MUNICIPIO_IBGE", "3550308"),
        inscricao_municipal=os.environ.get("INSCRICAO_MUNICIPAL") or None,
    )
    sufixo = uuid.uuid4().hex[:8]

    venda = Venda(
        referencia=f"venda-{sufixo}",
        emitente=emitente,
        itens=[
            ItemVenda("PAO-FR", "PAO FRANCES", "19059090", Decimal("0.500"), "KG", Decimal("18.90")),
            ItemVenda("CAFE-P", "CAFE COADO PEQUENO", "21011110", Decimal("1"), "UN", Decimal("5.00")),
        ],
        pagamentos=[Pagamento(FormaPagamento.PIX, Decimal("14.45"))],
    )
    r = provedor.emitir_nfce(venda)
    print(f"NFC-e {r.referencia}: {r.status.value} n.{r.numero} {r.mensagem or ''}")
    if r.url_danfe:
        print("  DANFE:", r.url_danfe)

    servico = Servico(
        referencia=f"atend-{sufixo}",
        emitente=emitente,
        tomador=Tomador(nome="Cliente Teste", cpf="12345678909"),
        descricao="Corte de cabelo masculino",
        valor=Decimal("45.00"),
        codigo_tributacao_nacional=os.environ.get("CTRIBNAC", "060101"),  # confirmar com contador
    )
    s = provedor.emitir_nfse(servico)
    for _ in range(10):  # NFS-e nacional é assíncrona
        if s.status != StatusDocumento.PROCESSANDO:
            break
        time.sleep(3)
        s = provedor.consultar_nfse(servico.referencia)
    print(f"NFS-e {s.referencia}: {s.status.value} n.{s.numero} {s.mensagem or ''}")
    if s.url_danfe:
        print("  DANFSe:", s.url_danfe)
    return 0


if __name__ == "__main__":
    sys.exit(main())
