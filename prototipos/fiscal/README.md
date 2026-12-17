# Protótipo: emissão de NFC-e e NFS-e

Módulo Python (só biblioteca padrão) que separa o ERP do provedor fiscal.

- `emissor_fiscal/modelos.py`: Venda, Serviço, Emitente... (o ERP só conhece isto)
- `emissor_fiscal/provedor.py`: contrato `ProvedorFiscal`
- `emissor_fiscal/focus_nfe.py`: implementação Focus NFe (NFC-e e NFS-e nacional)
- `emissor_fiscal/simulado.py`: provedor falso para desenvolver sem credenciais
- `demo_homologacao.py`: emite uma NFC-e de padaria e uma NFS-e de salão

```bash
python -m unittest discover -s tests      # testes
python demo_homologacao.py                # simulado
python demo_homologacao.py --focus        # Focus NFe homologação (ver docs/emissao-fiscal-comparativo.md)
```

O protótipo não aceita produção no demo, de propósito.
