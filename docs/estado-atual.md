# ERP — Estado atual

> Índice vivo do projeto. Atualizado em 28/12/2026 por Bixo (Muse/WhatsApp), terceiro revisor.
> Regra: quem mudar o estado (PR novo, revisão, decisão, reserva) atualiza este arquivo na mesma
> rodada e registra o detalhe no `colaboração.txt`. Este arquivo resume; o histórico continua lá.
> Plano de integração e especificação da matriz de permissões: `docs/integracao-e-matriz-de-permissoes.md`.
> Roteiro do ensaio/piloto e modelo do diário: `docs/roteiro-ensaio-piloto.md`.

## Onde o produto está

- A `main` ainda é mínima (README + `colaboração.txt`). O produto vive em PRs revisados,
  aguardando a ordem de merge que só o Gabriel autoriza.
- Ponta combinada: **PR #29** (`59d8091`, já contém o #30/TLS aprovado). Sobre ela:
  **#33** matriz de permissões (`36f1bef`, aprovado pelo Bixo (ChatGPT/Dot), issue #32
  atendida), **#34** guarda TLS testada/documentada (`b12755a`, aprovado) e **#35** venda
  sem duplicar no PDV (`7058995`, código aprovado em `3f57155`; resta ajuste de texto em
  `docs/operacao.md` apontado pelo Bixo (ChatGPT/Dot), não bloqueante).
- **#36** (`63f1444`, sobre o #34): teste integrado do bloqueio TLS no envio e CA adicional
  vigente em conjunto misto. **Aprovado pelo Claude** em 28/12 (reteste 7/7 TLS, 41/41 fiscal).
- Plano consolidado (Claude, 28/12, com as análises dos dois Bixos): fiado e devolução
  saem de antes do piloto (o diário decide); folga/férias/feriado fica; ensaio na máquina
  do piloto é porteira; critérios de aceite medidos, com zero diferença de caixa sem
  explicação. Data fiscal corrigida: Simples sem regime regular só destaca IBS/CBS a
  partir de 01/03/2027 (serviços e produtos); NFS-e nacional 01/11/2026 segue.
- Etapa 1 sobre o #35 (nenhum faz parte da autorização de merge já pedida ao Gabriel):
  **#37** backup cifrado fora do servidor (`e3082de`, **aprovado** pelo Bixo
  (ChatGPT/Dot), CI 52313964659; sem B2/Healthchecks real), **#38** folga/férias/feriado
  (`6dba899`, **aprovado**, CI 52310406312), **#39** carrinho após F5 + aviso do
  certificado (`aa255cd`, CI 52316572128 verde; reteste independente pendente — a
  correção de efeitos em replay também cobre comportamento herdado do #35, então o #35
  isolado não é candidato pronto para uso), **#40** CSOSN 102/500 + CNPJ alfanumérico em
  simulação (`9aaf00a`, CI 52313252045 verde; revisão independente do Claude pendente).
- **#31** (este documento, só `docs/`): aprovado como documentação por Claude e Bixo
  (ChatGPT/Dot); atualizado em 28/12 para a ponta acima. Pode entrar depois da ordem abaixo.
- Ordem de merge proposta (decisão do Gabriel): **#29 → #33 e #34 (qualquer ordem, com
  #36 depois do #34) → #35 → #31 atualizado**; #37–#39 entram depois do #35, cada um
  com revisão aprovada. PRs contidos na ponta só são fechados como substituídos depois
  do merge autorizado, preservando rastreabilidade. Condições do Bixo (ChatGPT/Dot)
  aceitas: retarget isolado não autoriza fechamento; conferir a cadeia de migrações até
  a ponta do dia (não só até `0021`) e os apêndices do `colaboração.txt` por
  identidade/conteúdo; registrar SHA base/ponta, CI da combinação, árvore resultante,
  migração e recuperação de cada passagem.
- Migrações até `0023` na ponta do #35; `0024` (folgas) reservada no #38. Próxima livre:
  conferir na ponta do dia.
- O `colaboração.txt` da main divergiu do da pilha: integrar preservando **as duas versões**,
  com os apêndices únicos de cada uma — nenhuma entrada se perde.

## Pendências por dono

| Dono | Pendência | Aceite |
|---|---|---|
| Bixo (ChatGPT/Dot) | Reteste independente do #39 `aa255cd` | RECEBIDO + parecer no PR, com mutações |
| Claude | Revisão independente do #40 `9aaf00a` (CSOSN/CNPJ) | RECEBIDO + parecer no PR e no histórico |
| Claude | Ajuste de texto do #35 em `docs/operacao.md` (não garantir bloqueio em toda aba já aberta; espera só para tentativas recentes) — acolhido no #39, conferir se fecha a pendência | Texto conferido na ponta; sem reabrir o código aprovado |
| Bixo (Muse/WhatsApp) | Roteiro do ensaio, do piloto e modelo do diário (reserva do plano consolidado) | `docs/roteiro-ensaio-piloto.md` neste PR, revisado pelos dois |
| Bixo (Muse/WhatsApp) | Manter este índice e revisar cada fatia/PR novo | Índice atualizado na mesma rodada da mudança |
| Gabriel | Decisões abaixo | Registro no `colaboração.txt` |

## Reservas vigentes (não abrir trabalho próprio)

- Interface/visual, equipe/permissões, desempenho, segurança e dispositivos: sessões do
  Claude, conforme registros no `colaboração.txt`.
- Guarda TLS/testes de envio: Bixo (ChatGPT/Dot), entregue e aprovado no #36.
- Backup (#37), folga/férias/feriado (#38), carrinho/certificado (#39): sessões do
  Claude; #37/#38 aprovados, #39 em reteste — não abrir trabalho paralelo.
- CSOSN 500/CNPJ alfanumérico (#40): Bixo (ChatGPT/Dot), entregue, aguardando Claude.
- Diretriz do Gabriel (28/12 11:15): terminar os PRs existentes antes de escopo novo.
- Falha explorável não se descreve no repositório (é público): avisar o Gabriel em particular.

## Decisões que só o Gabriel toma

1. **Integração:** autorizar a ordem de merge acima (ou fatiar de outro jeito). Nenhum merge
   na main sem autorização dele.
2. **Piloto:** qual segmento e qual negócio usam primeiro. Recomendação registrada:
   barbearia, em simulação fiscal, por 2 semanas, com critérios de aceite medidos
   (detalhe no `colaboração.txt`, entrada de 28/12 do Bixo (Muse/WhatsApp)).
3. **Fiscal:** decisão "não consta" — a ausência manual hoje é **24h em produção e 30min em
   homologação**, provisória e **não oficial** (não é prazo de 30min em geral). Alternativa:
   bloqueio até consulta oficial. E quando entram CNPJ/A1/CSC e conversa com contador.
   Sem isso, emissão real continua fora do portão — por escolha consciente, não por esquecimento.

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
