# Ensaio local da NFC-e com CSOSN e CNPJ

No Simples, o produto usa o CSOSN próprio ou, se não informado, o padrão da empresa. O emissor monta 102, 103, 300 e 400 em `ICMSSN102` e 500 em `ICMSSN500`. Outros códigos precisam de implementação antes de uso. O bloqueio acontece antes da reserva de número. O reenvio de uma nota incerta ou em contingência conserva o código original, mesmo após alteração do cadastro. Notas antigas com grupo incompatível ficam para conferência, sem conversão automática nem retransmissão. Não troque o código para contornar a validação.

O grupo 500 contém somente origem e CSOSN. O esquema admite a omissão dos grupos opcionais. Se a operação exigir dados de retenção, base, alíquota ou valores efetivos, o ERP ainda não atende esse caso. Confirme o enquadramento, CFOP e exigências da UF com a contabilidade.

## Reproduzir sem transmissão

Baixe o [PL 010i v1.02 de 07/12/2026](https://dfe-portal.svrs.rs.gov.br/NFE/DownloadArquivoEstatico/?sistema=NFE&tipoArquivo=2&nomeArquivo=PL_010i_v1.02.zip) pelo [portal da SVRS](https://dfe-portal.svrs.rs.gov.br/Nfe/Documentos). O SHA-256 do ZIP é `47816c411efac8b585e98d2f7526e9ccf30c96aa4824599f3684270adaf5f25b`. Com as dependências de desenvolvimento instaladas e Python 3 com lxml, execute na raiz do projeto

```sh
node --import tsx scripts/validar-nfce-local.mjs /caminho/PL_010i_v1.02.zip
```

O script confere o hash. Gera certificados autoassinados temporários em memória e chama somente a montagem local do SDK @nfewizard/nfce 1.2.0. Não passe credenciais. São vinte XMLs completos com assinatura e QR, cinco CSOSN, dois tipos de CNPJ do emitente e dois tipos de emissão (normal e contingência). A chave no Id, no QR e após leitura do XML deve coincidir com a calculada pelo ERP. O lxml usa `NFe/nfe_v4.00.xsd` e suas dependências originais. Para cada XML válido, a troca do grupo sem alterar o CSOSN deve falhar.

## Limites de uso

O cadastro normaliza o CNPJ e valida os dois dígitos. A chave tem 44 posições, com letras permitidas somente nas primeiras 12 posições do CNPJ. O ERP usa o valor ASCII menos 48 no módulo 11. A simulação preserva CNPJ de emitente e de cliente. Fora da simulação, a NFC-e identifica o consumidor apenas por CPF. Cliente com CNPJ numérico ou alfanumérico não gera o grupo `dest`. Se a operação exigir identificação por CNPJ, use o documento fiscal adequado. O ERP bloqueia CNPJ alfanumérico do emitente antes da reserva e mantém o bloqueio para o tomador na DPS. A configuração em ambiente de envio também sinaliza a limitação.

O ensaio prova a estrutura do XML e a consistência da chave. Faltam a validação independente da assinatura e do QR, a homologação autorizada por UF e a comprovação de autorização, consulta, contingência e cancelamento ponta a ponta. O contrato local de consulta não ativa transporte. Não há habilitação da NFS-e real nem validação de DPS por este ensaio.

## Referências oficiais

- [Receita Federal, manual de cálculo dos DVs do CNPJ](https://www.gov.br/receitafederal/pt-br/centrais-de-conteudo/publicacoes/documentos-tecnicos/cnpj/manual-dv-cnpj.pdf), exemplo 12.ABC.345/01DE-35.
- [NT conjunta DFe 2025.001 v1.00, seção 5](https://dfe-portal.svrs.rs.gov.br/DFE/DownloadArquivoEstatico/?sistema=DFE&tipoArquivo=3&nomeArquivo=DFe%20NTCJ%202025.001_CNPJ%20Alfa_v1.00.pdf).
- [NT 2026.004 v1.01, alteração dos esquemas](https://dfe-portal.svrs.rs.gov.br/NFE/DownloadArquivoEstatico/?sistema=NFE&tipoArquivo=3&nomeArquivo=NT_2026.004_v1.01_AlteraSchemaNFCeNFeCNPJAlfa.pdf).
- [MOC NF-e e NFC-e, leiaute do ICMS, grupos N10d e N10g](https://moc.sped.fazenda.pr.gov.br/NFe_NFCe/Leiaute.html).
