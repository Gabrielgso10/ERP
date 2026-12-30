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
| Produção | + CSC de produção | Nota com valor fiscal. Só o **administrador** consegue ligar e, com ela ligada, só ele muda a configuração fiscal e o certificado. |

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
7. **Não troque para Produção só porque uma nota passou em homologação.** Antes, cumpra o
   portão fiscal abaixo. Depois o administrador troca para **Produção** e informa o CSC de produção.

### Portão fiscal antes de Produção

Produção só é liberada quando todos os itens estiverem cumpridos e registrados (data, versão por SHA e quem conferiu):

- [ ] Homologação real com o CNPJ e o A1 da empresa: autorização, rejeição corrigida e reenviada, cancelamento
      (110111) e uma NFC-e de contingência transmitida e autorizada.
- [ ] Falha de envio provocada em homologação (rede cortada depois do envio) termina em "a conferir", sem segunda
      nota com outro número para a mesma venda.
- [ ] Decisão do Gabriel sobre a liberação manual "não consta" em produção (hoje: só após 24 h, registro não oficial;
      decisão provisória do coordenador, a rever).
- [ ] Consulta oficial por chave ligada e testada **ou** procedimento escrito de conferência no portal da SEFAZ,
      aceito pelo contador.
- [ ] Inutilização de numeração: implementada e testada, **ou** rotina combinada com o contador para inutilizar pelo
      portal os números pulados.
- [ ] Cadeia de certificados da SEFAZ do estado conferida dentro da imagem Docker de produção (a biblioteca desliga a
      validação do servidor em homologação quando não encontra CA adicional; ver tarefa G no colaboração.txt).
- [ ] NFS-e: só ligar emissão real depois de homologar na Sefin Nacional; até lá, serviços ficam sem NFS-e real.
- [ ] CFOP, CSOSN, NCM e código de serviço conferidos pelo contador.

Se qualquer item estiver aberto, a empresa continua em Simulação ou Homologação.

## Regras implementadas

- Só Simples Nacional e MEI (CRT 1, 2 e 4). Regime normal ainda não.
- O emissor aceita os códigos 102, 103, 300 e 400 no grupo `ICMSSN102` e 500 no grupo `ICMSSN500`. No produto, o campo em branco usa o padrão da empresa.
  Antes de atualizar, confira o padrão em Configurações → Nota fiscal e os produtos com outros códigos.
  Os cadastros antigos são preservados, mas um código não suportado impede salvar o cadastro ou emitir a NFC-e
  até a revisão. Não apague nem troque o código para contornar o aviso. Se a operação exigir outro grupo
  ou informações adicionais de retenção, use um emissor compatível e consulte a contabilidade.
- Venda mista vira duas notas: NFC-e dos produtos e NFS-e dos serviços. Desconto e pagamentos são divididos
  proporcionalmente; venda só de produtos manda o troco (`vTroco`).
- Uma nota válida por venda e tipo (índice único no banco), numeração própria por empresa, série e ambiente,
  sem repetir número (`fiscal_sequences`).
- CPF do cliente cadastrado vai na NFC-e; na NFS-e, CPF/CNPJ, nome e e-mail do tomador.
- Cancelamento só por quem tem o acesso **Cancelar notas fiscais**, com justificativa de 15 a 255 caracteres. Cancelar a venda no ERP **não**
  cancela a nota sozinho: a tela avisa para cancelar a nota também (NFC-e tem prazo curto, em geral 30 minutos).
- XML autorizado fica no banco (tabela `fiscal_documents`) e entra no backup diário. A lei exige guardar por 5 anos.
  Na NFC-e, é o `nfeProc`: a nota assinada, sem alteração, mais o protocolo da SEFAZ. É o que sai no download e no
  pacote do contador. A contingência ainda não transmitida guarda só a nota assinada.
- O protocolo só é juntado se chave, resumo, ambiente e formato conferirem com a nota. Se não, a nota continua
  autorizada e nada é reenviado, mas a venda, a lista de notas, o nome do arquivo e o pacote do contador (pasta
  `xml/sem-protocolo` e coluna XML) avisam que falta o protocolo. Vale também para notas anteriores e para as autorizadas
  por conferência manual. O XML completo é baixado no portal da SEFAZ; ainda não há como enviá-lo ao sistema.
  Resposta 100 de outro ambiente não autoriza: a nota fica a conferir.
- Na contingência, o XML guardado é sempre o que foi assinado e entregue ao cliente; a resposta da transmissão só
  acrescenta o protocolo. "Transmitir pendentes" pula as notas a conferir: essas só saem uma a uma, pela tela da venda.
- A confirmação do cancelamento independe do arquivo. Falha na conferência documental não libera reenvio.
  - **Completo.** O sistema confere o esquema, o pedido, o protocolo e a assinatura do evento. Guarda o
    `procEventoNFe` em `cancel_event` e confere novamente antes do download ou da inclusão no ZIP do contador
    (`xml/canceladas/<chave>-cancelamento.xml`). O pacote do mês do cancelamento inclui o evento mesmo
    quando a venda ocorreu antes, sem duplicar o faturamento.
  - **Ausente.** Não há troca registrada, como pode ocorrer em notas antigas ou conferidas manualmente.
  - **Não comprovado.** O arquivo não é distribuído. Quando o esquema da biblioteca, os lotes, o pedido,
    a assinatura do evento e o protocolo permitem vincular os dois trechos à operação, mas a conferência
    documental adicional falha, o banco preserva separadamente os textos originais de `evento` e `retEvento`
    até 64 KiB somados em UTF-8 (`naoComprovado.retido = true`). Sem essas garantias ou acima do limite,
    registra apenas a não retenção (`retido = false`), além dos dados da operação. Não arquiva o envelope
    de transporte. Essa guarda parcial não autentica o retorno da SEFAZ nem substitui o comprovante.
    Em caso de ausência ou dúvida, obtenha o evento no portal da SEFAZ antes de enviar ao contador.
- Se a SEFAZ assinar o protocolo (opcional no esquema), a assinatura não entra no `nfeProc` do banco. Ela fica no
  arquivo da nota na pasta `autorizados` do volume fiscal, que também entra no backup.
- Erros de comunicação aparecem como "Sem comunicação com a SEFAZ..." para o usuário tentar de novo.

### Falhas no envio e contingência off-line da NFC-e

**Se aparecer “NFC-e bloqueada” por falha na cadeia de confiança TLS**, interrompa a tentativa e avise o
responsável pela instalação. A verificação ocorre ao carregar o cliente fiscal, antes de qualquer envio.
O mesmo cliente gera a contingência off-line, então ela também fica bloqueada. Essa falha local não
indica indisponibilidade da SEFAZ e não esclarece o resultado de tentativas anteriores.

Confira o relógio do servidor e a cadeia instalada. A guarda exige ao menos uma autoridade adicional
vigente em PEM. Autoridades vencidas ou futuras podem coexistir com ela no mesmo arquivo. O TLS
ainda precisa validar a cadeia apresentada pelo servidor e o nome do host na conexão.
Corrija a instalação e execute `node scripts/smoke-tls-nfce.mjs` na raiz do projeto com as
dependências instaladas e OpenSSL disponível. O build Docker também executa o teste com certificados
temporários e conexão local. Antes de tentar novamente, confira a situação da nota no ERP.
Nunca desative a verificação TLS para liberar o caixa.

O que acontece depende de a SEFAZ ter recebido ou não a nota (`classificarFalhaEnvio`):

| Falha | Exemplo | O que o sistema faz |
| --- | --- | --- |
| Conexão nem abriu | DNS, `ECONNREFUSED`, sem rota | Contingência off-line (`tpEmis` 9) **com o mesmo número**: nada chegou à SEFAZ. |
| Sem resposta conclusiva | tempo esgotado, conexão caiu, HTTP 5xx, resposta sem `cStat` | Nota fica **Sem resposta: conferir** (`processando` + `needs_check`), com a chave calculada. Ninguém emite outra nota da venda. |
| Falha após iniciar o envio | HTTP 403, 429 ou exceção desconhecida | Conferir a chave antes de outra emissão. Verificar certificado e acesso no caso de 403. |

O número de uma nota que pode ter chegado à SEFAZ nunca volta em contingência (Ajuste SINIEF 19/16, cláusula 11,
§2º, I). Para a nota a conferir, a venda mostra:

- **Tentar de novo**: reenvia em emissão normal com a mesma chave (a nota é remontada com o mesmo número, código e
  data, e o sistema confere a chave). 100 com chave e ambiente correspondentes e protocolo de 15 ou 17 dígitos = autorizada. 204 exige conferência. Qualquer outra resposta não prova nada
  (a 704 de atraso é checada antes da duplicidade) e a nota continua a conferir.
- **Emitir em contingência com outro número**: para o cliente que não pode esperar. A nota incerta vira
  **Substituída: conferir** e a venda ganha uma NFC-e em contingência com número novo.
- Gestão: mantenha a nota em conferência. Uma ausência pontual não comprova
  que o número esteja livre para inutilização. Para notas substituídas, confira ambas as chaves
  e o evento específico na UF. O ERP não oferece cancelamento comum para esses casos.

Painel e Notas fiscais mostram as notas a conferir até alguém resolver.

Contingência pendente:

- Status: **Contingência (falta transmitir)**. Conta como a nota válida da venda.
- Transmissão: **Transmitir agora** na venda (qualquer usuário) ou **Transmitir pendentes** em Notas fiscais
  (gestão). Prazo: logo que a conexão voltar, até o fim do primeiro dia útil após a emissão. O painel avisa.
- 100 com chave e protocolo = autorizada. 204 permanece pendente para conferência. 539 (número com outra chave) fica rejeitada e a conferir. Outra recusa fica rejeitada
  com o motivo. Falha de rede ou erro local mantém a contingência com o motivo anotado.
- Para retransmitir, o sistema usa o XML assinado guardado (o `jsonb` reordena os grupos).

Envio simultâneo: cada envio reserva a nota por 2 minutos (`sending_until`) e só grava o resultado se a nota ainda
estiver no estado esperado e no mesmo ambiente das configurações. Duas telas não transmitem a mesma nota.

Testes: `npm run test:db` (banco migrado) cobre 403, tempo esgotado, duplicidade sem confirmação, 704,
reenvio simultâneo, contingência com número novo, conexão sem abrir, transmissão simultânea e troca de ambiente,
com um emissor de mentira. **Falta** a SEFAZ real em homologação.

## O que ainda falta (depende de teste real)

- Testar contra a SEFAZ e a Sefin com CNPJ e certificado reais (as mensagens de rejeição reais vão guiar ajustes).
- Autorização real de uma NFC-e de contingência em homologação.
- **Inutilização** de números pulados por rejeição (a biblioteca usada não tem esse serviço; precisa implementar o
  pedido `inutNFe` e testar na SEFAZ).
- Consulta automática do protocolo pela chave (a biblioteca não tem o serviço para NFC-e); hoje a conferência é
  manual no portal, sem baixa automática ou liberação do número no ERP.
- Aviso por e-mail de contingência perto do prazo (hoje fica no painel e em Notas fiscais).
- Envio da NFC-e/NFS-e por e-mail ou WhatsApp ao cliente.
- Regime normal (ICMS/PIS/COFINS calculados) e substituição tributária por produto além do CSOSN 500.

## Custos que não dependem do ERP

- Certificado A1 de cada empresa cliente (cerca de R$ 100 a 250 por ano, pago pelo cliente).
- CSC e emissor nacional da NFS-e são gratuitos.

### Fidelidade do reenvio normal

Antes de chamar o emissor, o ERP guarda o JSON fiscal na ordem original no campo
`payload.nfceJsonV1` da NFC-e. O texto preserva a ordem das tags mesmo dentro de JSONB.
Não inclui as credenciais do cliente fiscal. O download de dados continua retornando
o JSON da nota. Ele contém dados pessoais e deve receber os mesmos cuidados que o XML.
A cópia preserva a entrada do emissor. Não substitui o XML assinado nem um protocolo.

O reenvio exige a mesma empresa, CNPJ, ambiente e chave. Alterações posteriores de
endereço ou catálogo não atualizam a nota. Para o formato legado sem ordem preservada,
o sistema só aceita remontagem se os dados inteiros coincidirem com o registro original.
Em caso de divergência, confira a situação oficial antes de prosseguir. Não altere a
venda ou o cadastro para forçar o reenvio. Ao retornar a uma versão anterior do ERP,
suspenda os reenvios até que o leitor do novo formato esteja disponível.

### Cancelamento da NFC-e

Aplique a migração 0013 antes do código. Ela cria `fiscal_documents.cancel_event`
sem preencher registros antigos. Não use o código anterior para cancelar ou resolver
pendências após a atualização. A versão antiga ignora a reserva da tentativa.

A gestão pode solicitar cancelamento ordinário de NFC-e autorizada da empresa no
mesmo ambiente, CNPJ e UF. O ERP registra a solicitação antes da chamada. A reserva
não expira automaticamente. Uma interrupção do servidor pode ocorrer antes ou depois
do envio. Nesse caso o registro indica uma tentativa, não prova de transmissão.

O cliente @nfewizard/nfce 1.2.0 devolve `response[]` com o conteúdo de `retEnvEvento`.
O ERP confere o lote 128, ambiente e identificador, e exige um único evento 135
vinculado à chave, ambiente, tipo 110111, sequência 1 e protocolo de evento próprio.
O protocolo de autorização continua em `protocol`. O protocolo do evento, quando
confirmado, fica em `cancel_event`, com o autor, justificativa e dados da tentativa.
Proteja o acesso a esses dados. Não escreva dados pessoais na justificativa.

Se o retorno estiver ausente, rejeitado ou divergente, ou se o limite local de 35 s
for atingido, a nota mantém o último estado confirmado e aparece a conferir. O cliente
pode concluir a requisição após o limite. Não há novo envio automático. Confira os
eventos e protocolos pela chave no ambiente correto com a gestão. A conciliação
automática ainda não está disponível. Não desbloqueie a nota editando o banco.
A simulação continua local. Ação indisponível para NFS-e real e cancelamento por
substituição (110112), que exige validação própria da substituta. A inutilização
de numeração é outra operação e não resolve um cancelamento pendente.

Referência: [MOC, Recepção de Evento, leiaute de retorno R03–R51](https://moc.sped.fazenda.pr.gov.br/NFe_NFCe/RecepcaoEventoGeral.html).
Antes da liberação fiscal, validar a resposta efetiva de cada autorizador em
homologação, a conciliação e a recuperação de uma tentativa interrompida.

### Consulta por chave — contrato local e limites

O ERP ainda não consulta a SEFAZ por chave. Em `@nfewizard/nfce` 1.2.0, a
classe pública em `dist/src/NFCEWizard.d.ts` e o código de execução não expõem
NFeConsultaProtocolo. A referência a recibo de autorização não equivale a uma
consulta de situação pela chave. O método `getConsultaProtocoloBody` de
`@nfewizard/shared` apenas extrai `retConsSitNFe` de uma resposta existente.

O [MOC NFeConsultaProtocolo, EP01–05 e ER01–10](https://moc.sped.fazenda.pr.gov.br/NFe_NFCe/NFeConsultaProtocolo.html)
é a referência do componente puro em `src/lib/fiscal/consulta.ts`.
`pedidoConsulta` seleciona os campos para consSitNFe, sem produzir XML.
`avaliarConsulta` recebe o conteúdo normalizado de retConsSitNFe com campos
textuais. Nenhum deles autentica a origem, faz requisições ou modifica o banco.

- Emissão exige chave de modelo 65 com dígito verificador, CNPJ do emitente,
  UF, ambiente e confirmação 100 no retorno e no protocolo vinculado. Havendo
  cancelamento pendente, um retorno 100 não encerra a pendência.
- Para 101, a análise requer também o pedido e o retorno do evento ordinário
  110111, sequência 1, recibo individual 135 e protocolo de evento distinto
  do protocolo de autorização. Consulte o [MOC Recepção de Evento](https://moc.sped.fazenda.pr.gov.br/NFe_NFCe/RecepcaoEventoGeral.html).
- Duplicidade 204, ausência 217, rejeição, contradição, evento 110112, formato
  legado ou múltiplos eventos permanecem inconclusivos para o avaliador.
  A inutilização é um procedimento independente e segue indisponível.

O fluxo manual existente é separado. Em produção, após 24 horas, a gestão pode
registrar “não consta” e liberar outra emissão com número novo. A espera é uma
regra local provisória. A ausência não comprova recusa da primeira nota. Existe
risco de duas autorizações para a mesma venda. Rever antes de usar em produção.

#### Adaptador de laboratório

`src/server/fiscal/consulta-local.ts` fica fora das rotas e ações do ERP.
Sem uma função de transporte injetada, retorna inativo. Só prepara SOAP 1.2 para
a chave de SP no ambiente 2. Nenhuma URL de serviço, certificado, cliente HTTP
ou gravação de banco está configurada. O namespace XML identifica o contrato.
A operação `NFeConsultaProtocolo4/nfeConsultaNF` segue a [NT 2016.002](https://www.nfe.fazenda.gov.br/PORTal/exibirArquivo.aspx?AspxAutoDetectCookieSupport=1&conteudo=FqiYXBVYKrc%3D#page=10)
e as constantes WSDL_V4_SP do pacote instalado. O WSDL publicado pelo autorizador
não foi consultado. Não extrapolar o formato para outras UFs.

O transporte de teste recebe corpo, Content-Type e AbortSignal. O prazo de
cinco segundos e o limite de 64 KiB são limites locais. O parser restringe
estrutura, ordem, versões e namespaces. Rejeita DTD, entidades declaradas,
grupos repetidos, eventos e assinaturas. Só aceita o subconjunto simples de
autorização para avaliação. O XML de cancelamento fica inconclusivo até haver
validação específica de assinatura e vínculo. Não há validação XSD em execução.

A auditoria devolvida contém motivo, instante e oficial=false. Não contém XML,
protocolo ou dados do emitente. A evidência é separada e não deve ir para logs.
O chamador futuro precisará persistir a auditoria com vínculo interno autorizado.

Execute `npm test -- tests/consulta-local.test.ts tests/consulta-nfce.test.ts`.
As mensagens de tests/fixtures/pedido-consulta-sp.xml e consulta-sp.xml são
sintéticas. Os elementos internos consSitNFe e retConsSitNFe foram conferidos
offline com os respectivos XSD v4.00 de @nfewizard/shared/resources/schemas.
Isso não valida a comunicação com o autorizador.

#### Ensaio local de TLS mútuo

Execute `npm test -- tests/consulta-mtls.test.ts` com a porta de loopback disponível.
O servidor temporário escuta somente em 127.0.0.1, em porta atribuída pelo sistema.
A autoridade de teste e as identidades de cliente e servidor são geradas em memória.
Não informe certificado A1, senha, CNPJ ou URL. O teste não precisa de banco.

O transporte em `tests/support/consulta-mtls.ts` usa HTTPS nativo com TLS 1.2 ou
superior. O cliente valida a CA local e o nome localhost no certificado, sem resolver
DNS. O servidor exige certificado de cliente aceito pela CA. O destino vem do
servidor do ensaio, o caminho é fixo e redirecionamentos são recusados. A resposta
precisa ser SOAP com status 200, sem compressão, em UTF-8, até 64 KiB inclusive
durante a leitura. O limite de cinco segundos do adaptador cancela a requisição.
Nenhum código de transporte do teste é importado pela aplicação.

A versão instalada de @nfewizard/nfce não expõe consulta por chave.
Em @nfewizard/shared 1.3.0, createHttpsAgent pode desabilitar a verificação do
servidor em homologação se não carregar CAs adicionais. Antes de usar qualquer
cliente real, verificar a cadeia carregada na imagem de destino e exigir que
CA não confiável e nome divergente sejam recusados também em homologação.
Não transportar para a aplicação as CAs ou identidades do ensaio.

O teste não cobre a cadeia ICP-Brasil, a leitura do A1, o WSDL do autorizador,
a assinatura de eventos ou o acesso externo. Para homologar, confirmar a UF,
o credenciamento e a autorização do emitente. Disponibilizar o certificado
somente no ambiente autorizado pelo mecanismo de segredos. Validar mensagens
reais autorizadas contra o XSD aplicável antes de normalizar os campos e
comparar o resultado com o portal. Não guardar XML real no repositório nem
em logs. Uma consulta inconclusiva não serve como prova de ausência.

#### Critérios antes de conectar

1. Selecionar um transporte compatível com NFC-e por UF e ambiente. Confirmar
   a versão, o endereço oficial, o esquema XML e o certificado do emitente.
   Nunca aceitar URL, empresa, chave livre ou retorno fiscal enviado pelo navegador.
2. Autorizar a gestão no servidor e carregar a nota da própria empresa por ID.
   Derivar a chave, CNPJ, ambiente e estado da tentativa do banco. Validar o
   XML do autorizador e preservar identificadores como texto, inclusive zeros.
3. Testar em homologação autorizada a normalização com retornos efetivos,
   inclusive evento cancelado, cancelamento pendente, indisponibilidade, 217,
   204 e tentativa em empresa alheia. Comparar o documento original com a
   evidência oficial. A chave sozinha não prova igualdade do conteúdo.
4. Antes de persistir, conferir se a tentativa continua atual e sem conflito
   com envio simultâneo ou substituição. Não sobrescrever o estado com resposta
   tardia. Auditar o vínculo e a origem sem gravar segredos nos logs.
   Revisar separadamente como arquivar o XML autorizado e os eventos.
5. Repetir as regressões com `npm test -- tests/consulta-nfce.test.ts`, os
   testes de banco e a tela da venda. Só ativar a integração após revisão cruzada.
