# Emissão de NFC-e e NFS-e: opções e recomendação

Pesquisa feita em 17/12/2026 e atualizada em 18/12/2026. Preços das páginas públicas de cada empresa.

## Resumo

**Recomendação (18/12/2026): emissor próprio, sem tarifa por nota.** O ERP fala direto com o governo:

- **NFC-e (padaria):** direto com a SEFAZ do estado, usando a biblioteca open source
  [NFeWizard](https://github.com/nfewizard-org/nfewizard-io) (`@nfewizard/nfce`, Node.js, GPL-3.0,
  atualizada em dez/2026 com a NT 2025.002 da reforma tributária e contingência offline).
- **NFS-e (salão/barbearia):** direto na API do Sistema Nacional NFS-e (Sefin Nacional), que é do
  governo e não cobra, usando `@nfewizard/nfse`. Desde 01/11/2026 ME/EPP do Simples emitem pelo
  emissor nacional em qualquer município.
- Código em `prototipos/fiscal/src/emissor-proprio.ts`. Os XMLs gerados (NFC-e e DPS, assinados)
  passam na validação dos schemas oficiais (`npm run validar`). Falta testar o envio de verdade em
  homologação, que exige CNPJ e certificado A1.

**O que continua custando (e não é do ERP):** o certificado digital A1 de cada cliente
(cerca de R$ 100 a 250 por ano, pago pelo próprio cliente, que já precisa dele para qualquer
emissor) e o CNPJ (abrir MEI é gratuito). CSC da NFC-e e acesso ao emissor nacional são gratuitos.

**O que o ERP passa a fazer sozinho:** numeração das notas, guardar os XMLs por 5 anos,
contingência offline quando a internet cair, acompanhar notas técnicas da SEFAZ (atualizando a
biblioteca) e cuidar dos certificados dos clientes com segurança.

**Licença:** a NFeWizard é GPL-3.0. Rodando como SaaS (o cliente usa pelo navegador, não recebe
o programa), a GPL não obriga a abrir o código do ERP. Se um dia o ERP for vendido para instalar
no computador do cliente, o código que usa a biblioteca teria de ser distribuído sob GPL; nesse
caso a alternativa seria `nfephp-org/sped-nfe` (LGPL/MIT, PHP) num serviço separado.

**Plano B pago: Focus NFe.** Continua no código (`focus-nfe.ts`) e funciona com o mesmo contrato
`ProvedorFiscal`. Vale considerar se o volume de suporte fiscal ficar pesado.

### Custo por cliente, emissor próprio x Focus NFe

| Cliente | Emissor próprio | Focus NFe |
| --- | --- | --- |
| Padaria com ~3.000 NFC-e/mês | R$ 0 por nota | ≈ R$ 200/mês |
| Salão com ~300 NFS-e/mês | R$ 0 por nota | ≈ R$ 117/mês |
| Certificado A1 do cliente | ~R$ 100 a 250/ano (do cliente) | o mesmo |

## Provedores pagos (pesquisa de 17/12/2026)

### Comparativo

| | Focus NFe | Nuvem Fiscal | NFE.io | ACBr API |
|---|---|---|---|---|
| NFC-e | Sim | Sim | Sim (planos à parte) | Sim |
| NFS-e padrão nacional | Sim (`/v2/nfsen`) | Sim (`provedor: nacional`) | Sim, foco em NFS-e | Não informa |
| NFS-e municipais (não nacionais) | ~4.050 municípios | Informa "provedores integrados" | Informa "prefeituras integradas" | "+5.000 prefeituras" |
| Preço de entrada | Retail R$ 62,90 (500 NFC-e + 100 NF-e, 1 CNPJ); Solo R$ 94,90 (100 docs, todos os tipos) | Plano grátis com cotas; pagos sem preço público | NFS-e: R$ 190 (250 notas); NFC-e: R$ 220 (2.000 notas) | Créditos anuais (1.000 a 50.000); preço só por e-mail |
| Muitos clientes (SaaS) | Start R$ 119,90 (3 CNPJs, +R$ 39,90/CNPJ); Growth R$ 572 (CNPJs ilimitados, 4.000 docs) | CNPJs ilimitados em qualquer plano | "CNPJ ilimitado" | Não informa |
| Nota excedente | R$ 0,055 (NFC-e Retail) a R$ 0,125 | Não público | Não informa | Sem excedente: créditos |
| Teste | 30 dias grátis; token de homologação | Sandbox com cota mensal (100 eventos no grátis) | "Experimente grátis" sem detalhes | Conta grátis, sandbox |
| Cadastro de empresa via API | Sim (Token Master) | Sim (`POST /empresas`, upload de certificado) | Sim | Não informa |

### Custo estimado por tipo de cliente (Focus NFe)

- **Padaria** com ~100 vendas/dia (~3.000 NFC-e/mês) no plano Retail: R$ 62,90 + 2.500 × R$ 0,055 ≈ **R$ 200/mês**.
  Volume alto de NFC-e é o ponto sensível do preço: vale negociar plano de revenda.
- **Salão/barbearia** com ~300 atendimentos/mês: Solo R$ 94,90 + 200 × R$ 0,11 ≈ **R$ 117/mês**.
- **Vários clientes pequenos** no Growth: R$ 572 por 4.000 documentos (≈ R$ 0,14/doc, CNPJs ilimitados).
- A partir de 01/01/2027 a Focus vai destacar CBS/IBS/ISS na fatura; estimam +6,38% no total.

## O que é preciso para testar em homologação (emissor próprio, gratuito)

1. CNPJ real e certificado digital A1 (.pfx) da empresa. Pode ser de um primeiro cliente, com autorização dele.
2. Inscrição estadual (para NFC-e) e CSC de **homologação**, gerado de graça no portal da SEFAZ do estado.
3. Para NFS-e: empresa com acesso ao emissor nacional (portal gov.br/nfse); o ambiente de testes é a "produção restrita".

```bash
cd prototipos/fiscal && npm install
export CERTIFICADO=empresa.pfx SENHA_CERTIFICADO=... CNPJ_EMITENTE=... IE_EMITENTE=... RAZAO_SOCIAL=... \
       UF=SP MUNICIPIO_IBGE=3550308 MUNICIPIO="SAO PAULO" ID_CSC=1 CSC=...
npm run demo:proprio
```

## O que é preciso para testar em homologação (Focus NFe, pago)

Mesmo em homologação, a Focus exige um CNPJ real e um certificado digital A1 válido.

1. Conta na Focus NFe (teste de 30 dias).
2. Empresa cadastrada no painel com o certificado A1 (.pfx) e a senha.
3. Para NFC-e: CSC (código de segurança do contribuinte) de **homologação**, gerado no portal da SEFAZ do estado.
4. Para NFS-e nacional: habilitar `habilita_nfsen_homologacao` na empresa; o município precisa estar no emissor nacional.
5. Token de homologação da empresa.

Depois disso:

```bash
cd prototipos/fiscal
export FOCUS_TOKEN_HOMOLOGACAO=...  CNPJ_EMITENTE=...  MUNICIPIO_IBGE=...
npm run demo:focus
```

## Pontos a validar com um contador

- `codigo_tributacao_nacional_iss` (cTribNac) e NBS para cabeleireiro/barbearia (o protótipo usa `060101`, item 6.01 da LC 116).
- CSOSN/CST e NCM de cada produto da padaria (o protótipo usa CSOSN 102, NCM 1905.90.90 para pão).
- Desde 03/11/2025, NFC-e não pode ser emitida para comprador com CNPJ: essas vendas exigem NF-e (modelo 55).
- Campos de IBS/CBS da reforma tributária nos dois documentos.

## Fontes

- NFeWizard (NFC-e/NFS-e em Node.js, GPL-3.0): https://github.com/nfewizard-org/nfewizard-io e https://www.npmjs.com/package/@nfewizard/nfce
- API NFS-e Nacional (Sefin, mTLS, DPS assinada): https://www.gov.br/nfse/pt-br/biblioteca/documentacao-tecnica/documentacao-atual/manual-contribuintes-emissor-publico-api-sistema-nacional-nfs-e-v1-2-out2025.pdf/@@download/file
- Como funciona a API NFS-e Nacional na prática: https://notagateway.com.br/blog/api-nfse-nacional/

- Focus NFe, preços: https://focusnfe.com.br/precos/ e https://focusnfe.com.br/precos/precos-2027-reforma-tributaria/
- Focus NFe, NFS-e nacional: https://focusnfe.com.br/guides/nfse/municipios-integrados/porto-alegre-rs/
- Focus NFe, cadastro de empresa e tokens: https://doc.focusnfe.com.br/docs/como-cadastrar-uma-empresa
- Focus NFe, NFC-e: https://focusnfe.com.br/produtos/nota-fiscal-consumidor-nfce/
- Nuvem Fiscal, limites e cotas: https://dev.nuvemfiscal.com.br/docs/limites/ e API: https://dev.nuvemfiscal.com.br/docs/api/
- NFE.io, preços: https://nfe.io/precos/ e https://nfe.io/precos/emissao-nfce
- ACBr API: https://projetoacbr.com.br/API
- Comparativo de terceiros (concorrente, usar com cuidado): https://www.notaas.com.br/blog/post/comparativo-apis-emissao-nfe-nfse-nfce/
