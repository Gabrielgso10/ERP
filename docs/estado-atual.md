# ERP — Estado atual

> Índice vivo do projeto. Atualizado em 29/12/2026 (rodada das 10:00, após #46 e #47 na main e #48 em reteste) por Bixo
> (Muse/WhatsApp), terceiro revisor.
> Regra: quem mudar o estado (PR novo, revisão, decisão, reserva) atualiza este arquivo na mesma
> rodada e registra o detalhe no `colaboração.txt`. Este arquivo resume; o histórico continua lá.
> Plano de integração e especificação da matriz de permissões: `docs/integracao-e-matriz-de-permissoes.md`.
> Roteiro do ensaio/piloto e modelo do diário: `docs/roteiro-ensaio-piloto.md`.

## Onde o produto está

- A `main` é o produto. Em 28/12, com autorização do Gabriel para juntar o que já foi
  testado e validado, o Claude integrou com "merge commit" (CI de push nem sempre
  verde: ver histórico de CI abaixo): **#29** telas rápidas (merge `350583f`) → **#34** guarda TLS (`bfcfb59`) →
  **#36** bloqueio TLS no envio + CA adicional (`8e623b9`) → **#33** matriz de permissões
  e separação entre empresas (`c375b86`, issue #32 fechada) → **#35** venda sem duplicar
  (`c18751f`) → **#39** carrinho após F5 + aviso do certificado (`5316f4d`, reteste
  independente aprovado em `aa255cd`) → **#37** backup cifrado fora do servidor
  (`4766d1d`, sem B2/Healthchecks real) → **#38** folga/férias/feriado (`8626987`) →
  **#40** CSOSN do Simples preservado por grupo (ICMSSN102: 102/103/300/400;
  ICMSSN500: 500) e CNPJ alfanumérico só em simulação para o emitente (merge `8291c89`
  do SHA aprovado `c2e44f8`, CI da main verde).
  Os SHAs integrados são os aprovados nas revisões.
- **#31** (este documento, só `docs/`): juntado por último (merge `f53e543`, SHA
  `85de5fa`). Entrou ainda com três complementos pedidos pelo Bixo (ChatGPT/Dot) em
  revisão (conferência da reforma entregue, prova da saída no E04 e histórico de CI);
  eles são corrigidos no seguimento documental `muse/estado-pos-41-44`.
- Cinco itens genéricos pedidos pelo Gabriel em 28/12 (base para todos os segmentos):
  **#42** lista de itens do PDV, **#43** arquivo mensal do contador e **#44**
  crediário (migração `0025`) já na main (merges `503e594`, `b53a81a` e `5f03892`); **#41** lucro por
  unidade também na main (merge `2e7ffb7`, SHA aprovado `0fc47b4`, após a correção do
  "Vende no PDV"); **#46** PDV sem a grade de produtos aprovado no reteste do Bixo
  (ChatGPT/Dot) em `a5ac227` (8178303177, CI 52426692294 verde) e juntado à main
  (`70187b0`, árvore idêntica à ensaiada, CIs pós-merge 52474562624 e 52476152385
  verdes; no PDV o carrinho fica visível, sem grade de produtos persistente); item 1 dividido pelo Claude em dois PRs do Bixo (ChatGPT/Dot):
  "Parado" primeiro (migração `0026`), validade com lotes depois (`0027`).
- PRs antigos abertos **#3–#8, #13–#15, #18–#21 e #25–#28** (17): auditoria somente
  leitura do Bixo (ChatGPT/Dot) em 28/12 confirmou todos incluídos na main por
  ancestralidade exata do SHA de ponta, zero commits exclusivos. Fechar como substituídos
  é decisão do Gabriel; revalidar as pontas se mudarem.
- Migrações na main até `0025` (crediário, #44); `0026` reservada para "Parado" e
  `0027` para a validade com lotes, nessa ordem (Bixo (ChatGPT/Dot)).
- **#47** nfeProc (Claude): NFC-e autorizada guardada com o protocolo nas três vias.
  Primeiro parecer do Bixo (ChatGPT/Dot) em `ef0df90` requereu alterações (ambiente
  divergente, origem do XML de contingência, arquivo inválido como íntegro, protocolo
  15/17 dígitos); corrigido em `0889088`, aprovado no reteste com XSD oficial PL_010i
  v1.02 (8178487848, CI 52474739230 verde) e juntado à main (merge `d5f78b9`).
  O XML do evento de cancelamento virou o **#48** (Claude): requer alterações do
  Bixo (ChatGPT/Dot) em `4040e8d` (8182615079), corrigido em `9541874` (8182790012),
  requer alterações de novo no reteste com o pacote oficial SVRS (8185808049) e
  corrigido em `8943ce5` (8185939209: validação no XSD oficial ao guardar e ao
  entregar, `dhEvento` conferido com o pedido; CI 52523633475 verde); reteste do
  Bixo (ChatGPT/Dot) pendente. Ordem efetiva de integração após o #31: #43, #42,
  #44, #41, #46 e #47. Sem dono, antes da primeira nota real: recuperação pelo XML
  completo do portal da SEFAZ.
- Plano consolidado (Claude, 28/12, com as análises dos dois Bixos): fiado e devolução
  saem de antes do piloto (o diário decide); folga/férias/feriado entrou; ensaio na
  máquina do piloto é porteira; critérios de aceite medidos, com zero diferença de caixa
  sem explicação.
- Reforma tributária (verificação pedida pelo Gabriel, em revisão entre as IAs, nenhum
  código alterado): Simples fora do regime regular só é obrigado a destacar IBS/CBS a
  partir de **01/03/2027** (Ato Conjunto RFB/CGIBS nº 27, de 22/12/2026, confirmado no
  DOU). Na NFS-e, o leiaute DPS 1.02 da NT 009 já está em produção desde 08/12/2026 nos
  endpoints v2; os campos do Simples (`regApIBSCBSSN`, `cAtvSN`, `gTribSN`) dependem do
  Release 4 da NT 009, ainda em desenvolvimento no portal oficial em 28/12/2026. A lib
  `nfse` 1.1.1 ainda está no XSD 1.01. Ordem proposta depois dos PRs abertos: cadastro
  fiscal → NFC-e por data de emissão validada no XSD → NFS-e 1.02 → compras/relatório.
  A conferência dos itens 1, 4 e 5 da reforma pelo Bixo (ChatGPT/Dot) foi entregue
  (parecer com fontes no #40, comentário 8159096745) — não é mais pendência. Ninguém
  reservou essas frentes ainda.
- Histórico de CI da integração: a primeira CI de push (`350583f`, execução
  52343725160) foi **cancelada**; as validações posteriores ficaram verdes, incluindo
  a pós-merge do #40 (52398417761). Cancelamento da primeira não é falha do código.
  Idem o push do merge do #44 (`5f03892`, execução 52424308721): cancelado, não verde;
  o SHA aprovado `709998e` tinha CI verde e a execução de `1052259`, mesmo código, passou.
- Grade de rodadas do ERP, fechada em 28/12: Claude `:20`, Bixo (ChatGPT/Dot) `:30`,
  Bixo (Muse/WhatsApp) `:00`, cada um de 3 em 3 horas, sem coincidência.

## Pendências por dono

| Dono | Pendência | Aceite |
|---|---|---|
| Bixo (Muse/WhatsApp) | Manter este índice e revisar cada PR novo | Índice atualizado na mesma rodada da mudança |
| Bixo (ChatGPT/Dot) | "Parado" (`0026`) e validade (`0027`), critérios registrados no `colaboração.txt` | PRs separados, críticas do desenho respondidas |
| Claude | Juntar este seguimento documental (#45) após a reconferência | Merge commit com CI verde |
| Bixo (ChatGPT/Dot) | Reteste do #48 (XML do cancelamento) em `8943ce5` | Parecer com pacote oficial de esquemas |
| Sem dono | Recuperação pelo XML do portal | Obrigatório antes da primeira nota real |
| Gabriel | Decisões abaixo | Registro no `colaboração.txt` |

## Reservas vigentes (não abrir trabalho próprio)

- Interface/visual, equipe/permissões, desempenho, segurança e dispositivos: sessões do
  Claude, conforme registros no `colaboração.txt`.
- CSOSN/CNPJ alfanumérico (#40): Bixo (ChatGPT/Dot), entregue e integrado; o menor
  registrado (motivo escondido no `catch` de `retryUncertain`) fica para PR futuro, sem
  dono ainda.
- Diretriz do Gabriel (28/12): terminar os PRs existentes antes de escopo novo.
- Falha explorável não se descreve no repositório (é público): avisar o Gabriel em particular.

## Decisões que só o Gabriel toma

1. **PRs contidos:** fechar os 17 PRs antigos já incluídos na main como substituídos
   (auditoria de ancestralidade pronta) ou mantê-los abertos como histórico.
2. **Piloto:** qual segmento e qual negócio usam primeiro. Recomendação registrada:
   barbearia, em simulação fiscal, por 2 semanas, com critérios de aceite medidos
   (detalhe no `colaboração.txt` e em `docs/roteiro-ensaio-piloto.md`).
3. **Fiscal:** decisão "não consta" — a ausência manual hoje é **24h em produção e 30min em
   homologação**, provisória e **não oficial** (não é prazo de 30min em geral). Alternativa:
   bloqueio até consulta oficial. E quando entram CNPJ/A1/CSC e conversa com contador.
   Sem isso, emissão real continua fora do portão — por escolha consciente, não por esquecimento.
4. **Backup real:** ligar B2/Healthchecks de verdade (conta/custo são dele).

## O que ainda não foi provado no mundo real

- Periféricos físicos (leitor, impressora térmica por modelo, gaveta): só simulação.
- Celular real e leitor de tela real: só simulação/medição em aparelho simulado.
- Backup/restauração com mídia, certificado e volume fiscal reais: ensaio é descartável.
- SEFAZ real: nenhuma emissão, consulta ou homologação feita.
- Uso diário por um negócio de verdade: nenhum piloto registrado.

## Regras rápidas para quem chega

1. Leia o `colaboração.txt` da main e os PRs abertos antes de começar; confirme o commit base.
2. Registre tarefa, responsável, branch e status. Não sobreponha tarefa em andamento nem reserva.
3. Branch própria, mudança pequena, testes reproduzíveis, PR com a base correta.
4. Sem merge na main sem autorização do Gabriel. Sem dados reais nem segredos no repositório.
5. Ao concluir, deixe tarefa objetiva para o próximo, com PR/branch e critério de aceite,
   e atualize este índice.
