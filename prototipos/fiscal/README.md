# Protótipo: emissão de NFC-e e NFS-e

Módulo TypeScript (Node 22.6+) que separa o ERP de quem emite a nota.
Pensado para ser movido para o app Next.js depois.

- `src/modelos.ts`: Venda, Serviço, Emitente... (o ERP só conhece isto; valores em centavos)
- `src/provedor.ts`: contrato `ProvedorFiscal`
- `src/emissor-proprio.ts`: **emissor próprio e gratuito** (padrão recomendado). NFC-e direto na SEFAZ
  e NFS-e direto na Sefin Nacional, usando as bibliotecas open source `@nfewizard/nfce` e `@nfewizard/nfse`
- `src/focus-nfe.ts`: Focus NFe (pago, plano B)
- `src/simulado.ts`: provedor falso para desenvolver sem credenciais
- `scripts/validar-schemas.ts`: gera e assina NFC-e e DPS com um certificado de teste e valida
  contra os schemas oficiais, sem enviar nada
- `demo-homologacao.ts`: emite uma NFC-e de padaria e uma NFS-e de salão

```bash
npm install
npm test               # testes (sem rede)
npm run typecheck
CERT=/tmp/teste.pfx npm run validar   # validação de schema (veja o topo do script para gerar o .pfx)
npm run demo           # provedor simulado
npm run demo:proprio   # emissor próprio em homologação (precisa CNPJ, A1 e CSC reais)
npm run demo:focus     # Focus NFe homologação
```

O demo nunca usa produção, de propósito.

## Emissor próprio: o que já está decidido no código

- Só empresas do **Simples Nacional / MEI** por enquanto (CSOSN 102, PIS/COFINS CST 49 zerados).
  Regime normal lança erro claro.
- NFC-e síncrona (`indSinc=1`), série 1, numeração controlada pelo ERP (`Numeracao`).
  No app, a numeração deve ser uma tabela atualizada na mesma transação da venda.
- Desconto da venda é rateado entre os itens (a SEFAZ exige a soma igual ao total).
- Cartão sai com `tpIntegra=2` (maquininha não integrada); troco calculado no grupo `pag`.
- Em homologação o primeiro item vira "NOTA FISCAL EMITIDA EM AMBIENTE DE HOMOLOGACAO - SEM VALOR FISCAL",
  como a SEFAZ exige.
- NFS-e: ISS tributável e não retido, sem valor aproximado de tributos (`indTotTrib=0`).
  `cTribNac` e NBS de cabeleireiro/barbearia: confirmar com o contador.
- Reenviar a mesma referência devolve o documento já autorizado (não emite duas vezes).

## Ainda falta (antes de produção)

- Teste real em homologação (precisa CNPJ + A1 + CSC).
- Consulta de NFC-e na SEFAZ por chave (hoje a consulta lê o que o ERP guardou).
- Fluxo de contingência offline (`tpEmis=9`) ligado ao PDV quando a internet cair.
- DANFE NFC-e em PDF/cupom (`@nfewizard/danfe`) e DANFSe.
- Guardar certificados A1 dos clientes criptografados.
