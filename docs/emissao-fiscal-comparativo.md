# Emissão de NFC-e e NFS-e: comparativo de APIs e recomendação

Pesquisa feita em 17/12/2026. Preços das páginas públicas de cada empresa; confirme antes de contratar.

## Resumo

**Recomendação: Focus NFe.** Tem preço público, emite NFC-e (padaria) e NFS-e no padrão
nacional (salão/barbearia) com a mesma API, cadastra empresas por API com o *Token Master*
(essencial para um ERP vendido a vários clientes), faz contingência offline automática da
NFC-e e oferece 30 dias de teste. Plano de entrada a partir de R$ 62,90/mês (só NFC-e) ou
R$ 94,90/mês (todos os documentos).

**Plano B: Nuvem Fiscal.** API moderna (OpenAPI, SDKs, OAuth) com plano gratuito e cota de
sandbox, mas os preços não são públicos e o site estava fora do ar quando pesquisamos.

## Comparativo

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

### Alternativa de longo prazo (sem custo por nota)

Para NFC-e, a biblioteca open source `nfephp-org/sped-nfe` (PHP, LGPL-3/MIT) fala direto com
a SEFAZ, e a NFS-e nacional tem API pública do governo. Elimina a tarifa por nota, mas o ERP
passa a cuidar de contingência, certificados, schemas e mudanças da reforma tributária. Só
compensa com volume alto de clientes.

## O que é preciso para testar em homologação (Focus NFe)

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
python demo_homologacao.py --focus
```

## Pontos a validar com um contador

- `codigo_tributacao_nacional_iss` (cTribNac) e NBS para cabeleireiro/barbearia (o protótipo usa `060101`, item 6.01 da LC 116).
- CSOSN/CST e NCM de cada produto da padaria (o protótipo usa CSOSN 102, NCM 1905.90.90 para pão).
- Desde 03/11/2025, NFC-e não pode ser emitida para comprador com CNPJ: essas vendas exigem NF-e (modelo 55).
- Campos de IBS/CBS da reforma tributária nos dois documentos.

## Fontes

- Focus NFe, preços: https://focusnfe.com.br/precos/ e https://focusnfe.com.br/precos/precos-2027-reforma-tributaria/
- Focus NFe, NFS-e nacional: https://focusnfe.com.br/guides/nfse/municipios-integrados/porto-alegre-rs/
- Focus NFe, cadastro de empresa e tokens: https://doc.focusnfe.com.br/docs/como-cadastrar-uma-empresa
- Focus NFe, NFC-e: https://focusnfe.com.br/produtos/nota-fiscal-consumidor-nfce/
- Nuvem Fiscal, limites e cotas: https://dev.nuvemfiscal.com.br/docs/limites/ e API: https://dev.nuvemfiscal.com.br/docs/api/
- NFE.io, preços: https://nfe.io/precos/ e https://nfe.io/precos/emissao-nfce
- ACBr API: https://projetoacbr.com.br/API
- Comparativo de terceiros (concorrente, usar com cuidado): https://www.notaas.com.br/blog/post/comparativo-apis-emissao-nfe-nfse-nfce/
