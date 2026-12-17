# Protótipo: emissão de NFC-e e NFS-e

Módulo TypeScript sem dependências (Node 22.6+) que separa o ERP do provedor fiscal.
Pensado para ser movido para o app Next.js depois.

- `src/modelos.ts`: Venda, Serviço, Emitente... (o ERP só conhece isto; valores em centavos)
- `src/provedor.ts`: contrato `ProvedorFiscal`
- `src/focus-nfe.ts`: implementação Focus NFe (NFC-e e NFS-e nacional)
- `src/simulado.ts`: provedor falso para desenvolver sem credenciais
- `demo-homologacao.ts`: emite uma NFC-e de padaria e uma NFS-e de salão

```bash
npm test               # testes (HTTP simulado)
npm run demo           # provedor simulado
npm run demo:focus     # Focus NFe homologação (ver docs/emissao-fiscal-comparativo.md)
```

O demo nunca usa produção, de propósito.
