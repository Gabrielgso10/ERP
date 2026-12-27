# Nota fiscal: como funciona e como homologar

O ERP emite as notas com **emissor próprio e gratuito** (sem tarifa por nota):

- **NFC-e** (modelo 65, venda de produtos no balcão): montada, assinada com o certificado A1 da empresa e enviada
  direto para a SEFAZ do estado.
- **NFS-e nacional** (serviços de salão e barbearia): DPS enviada para o emissor nacional do governo (Sefin Nacional).

A comunicação com a SEFAZ e a Sefin é feita pela biblioteca open source NFeWizard (`@nfewizard/nfce` e
`@nfewizard/nfse`, GPL-3.0: pode ser usada em SaaS; não distribua o sistema como programa instalável sem rever a licença).
A tradução da venda para a nota está em `src/lib/fiscal/` (funções puras, testadas em `tests/fiscal.test.ts`) e o envio
em `src/server/fiscal/`. O protótipo original, com validação contra os XSD oficiais, continua em `prototipos/fiscal`.

## Ambientes

| Ambiente | Precisa de | O que faz |
| --- | --- | --- |
| Simulação (padrão) | Dados da empresa | Monta e confere a nota, numera e guarda o JSON. Nada é enviado. Bom para treinar e demonstrar. |
| Homologação | + certificado A1 e CSC de homologação | Envia de verdade para o ambiente de teste da SEFAZ/Sefin. Sem valor fiscal. |
| Produção | + CSC de produção | Nota com valor fiscal. Só o **dono** consegue ligar. |

## Passo a passo da homologação (quando houver CNPJ e certificado)

1. **Configurações > Nota fiscal**: preencha razão social, CNPJ, IE, endereço, CEP e código IBGE do município
   exatamente como no cartão CNPJ. O quadro "Pronto para emitir?" mostra o que falta.
2. Envie o **certificado A1** (.pfx) e a senha. O sistema confere a senha, a validade e o CNPJ do certificado.
   Arquivo e senha ficam cifrados no banco (AES-256-GCM com `FISCAL_SECRET`).
3. **NFC-e**: no portal da SEFAZ do estado, gere o **CSC de homologação** (ID + token) e informe.
4. Com o contador, confirme: CFOP (padrão 5102), CSOSN (padrão 102), NCM de cada produto e o código de tributação
   nacional dos serviços (ex.: 060101). Produto sem NCM usa o NCM padrão da empresa.
5. Troque o ambiente para **Homologação**, faça uma venda no PDV e clique em **Emitir NFC-e** (ou ligue
   "Emitir sozinho ao finalizar a venda").
6. Resultado aparece na venda e em **Notas fiscais**: autorizada (com chave, protocolo, XML e QR Code no cupom) ou
   rejeitada com o motivo da SEFAZ. Rejeitada pode ser emitida de novo depois de corrigir.
7. Funcionou em homologação? O dono troca para **Produção** (e informa o CSC de produção).

## Regras implementadas

- Só Simples Nacional e MEI (CRT 1, 2 e 4). Regime normal ainda não.
- Venda mista vira duas notas: NFC-e dos produtos e NFS-e dos serviços. Desconto e pagamentos são divididos
  proporcionalmente; venda só de produtos manda o troco (`vTroco`).
- Uma nota válida por venda e tipo (índice único no banco), numeração própria por empresa, série e ambiente,
  sem repetir número (`fiscal_sequences`).
- CPF do cliente cadastrado vai na NFC-e; na NFS-e, CPF/CNPJ, nome e e-mail do tomador.
- Cancelamento só por dono/gerente, com justificativa de 15 a 255 caracteres. Cancelar a venda no ERP **não**
  cancela a nota sozinho: a tela avisa para cancelar a nota também (NFC-e tem prazo curto, em geral 30 minutos).
- XML autorizado fica no banco (tabela `fiscal_documents`) e entra no backup diário. A lei exige guardar por 5 anos.
- Erros de comunicação aparecem como "Sem comunicação com a SEFAZ..." para o usuário tentar de novo.

### Contingência off-line da NFC-e

Quando a SEFAZ não responde (sem internet, tempo esgotado, HTTP 5xx, 403 de proxy/firewall, 408 ou 429), a
NFC-e é emitida em **contingência off-line** (`tpEmis` 9), com a mesma numeração, data/hora de entrada em
contingência (`dhCont`) e justificativa (`xJust`). A nota é assinada, o cupom sai com QR Code e o aviso
"EMITIDA EM CONTINGÊNCIA - Pendente de autorização", e a venda não fica travada.

- Status na tela: **Contingência (falta transmitir)**. Ela conta como a nota válida da venda (não deixa emitir outra).
- Transmissão: botão **Transmitir agora** na venda ou **Transmitir pendentes** em Notas fiscais (o aviso aparece
  enquanto houver pendência). A SEFAZ exige o envio até o fim do primeiro dia útil seguinte à emissão.
- Resultado: autorizada ganha protocolo; recusada pela SEFAZ fica **Rejeitada** com o motivo (corrigir e emitir de
  novo); se a transmissão falhar por rede ou erro local, a nota continua em contingência com o motivo anotado.
- Rejeição comum que não é falha de rede (ex.: CNPJ inválido) não entra em contingência: aparece como rejeitada.
- Duplicidade (204/539) na transmissão: a mensagem explica que a primeira tentativa provavelmente chegou à SEFAZ e
  mostra a chave para consulta. A biblioteca não tem consulta por chave, então a conferência é manual no portal.
- Para retransmitir, o sistema usa o XML assinado guardado (o JSON do banco não serve, porque o `jsonb` reordena
  os grupos). O conversor da biblioteca devolve `tpEmis` como texto; `contingencyPayloadFromXml` corrige isso.
- Testado: emissão em contingência e tentativa de transmissão com a SEFAZ inacessível (e2e). **Falta** validar a
  autorização real da contingência em homologação (depende de CNPJ e certificado).

## O que ainda falta (depende de teste real)

- Testar contra a SEFAZ e a Sefin com CNPJ e certificado reais (as mensagens de rejeição reais vão guiar ajustes).
- Autorização real de uma NFC-e de contingência em homologação.
- **Inutilização** de números pulados por rejeição (a biblioteca usada não tem esse serviço; precisa implementar o
  pedido `inutNFe` e testar na SEFAZ).
- Aviso automático (painel/e-mail) de contingência perto do prazo; hoje o aviso fica em Notas fiscais.
- Envio da NFC-e/NFS-e por e-mail ou WhatsApp ao cliente.
- Regime normal (ICMS/PIS/COFINS calculados) e substituição tributária por produto além do CSOSN 500.

## Custos que não dependem do ERP

- Certificado A1 de cada empresa cliente (cerca de R$ 100 a 250 por ano, pago pelo cliente).
- CSC e emissor nacional da NFS-e são gratuitos.
