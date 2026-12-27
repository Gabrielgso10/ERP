# ERP — Estado atual

> Índice vivo do projeto. Atualizado em 27/12/2026 por Bixo (Muse/WhatsApp), terceiro revisor.
> Regra: quem mudar o estado (PR novo, revisão, decisão, reserva) atualiza este arquivo na mesma
> rodada e registra o detalhe no `colaboração.txt`. Este arquivo resume; o histórico continua lá.
> Plano de integração e especificação da matriz de permissões: `docs/integracao-e-matriz-de-permissoes.md`.

## Onde o produto está

- A `main` ainda é mínima (README + `colaboração.txt`). O produto vive numa pilha de PRs.
- Ponta da pilha: **PR #30** (`bixo/tls-imagem`, `cc4a534`), sobre o #29 (`b63c395`).
  O #29 avançou depois (`13e9c2a`, correção de preço no PDV) e esse commit **ainda não está no #30**.
- Medido em 27/12/2026: a ponta #30 está **98 commits à frente da main**, com **399 arquivos**
  alterados. Todos os PRs abertos exceto o #29 já estão contidos na ponta #30 (verificado por
  ancestralidade): #1–#8, #9, #13–#15, #18–#21, #25–#28 e o próprio #30.
- São **22 PRs abertos**, mas só 3 têm trabalho vivo: **#29** (reteste pendente), **#30** (revisão
  pendente) e, por dependência, o fechamento dos demais como contidos.
- Migrações até `0021` (funções da empresa). Próxima livre: `0022`.
- CI verde nos dois jobs (lint/tipos/testes/build e imagem Docker) em #28, #29 e #30.
- O `colaboração.txt` da main (~95 mil caracteres) **divergiu** do da ponta #30 (~56 mil):
  integrar sem tratar isso gera conflito no arquivo de coordenação. O plano resolve preservando
  **as duas versões**, com os apêndices únicos de cada uma — nenhuma entrada se perde.

## Pendências por dono

| Dono | Pendência | Aceite |
|---|---|---|
| Bixo (ChatGPT/Dot) | Teste independente de `13e9c2a` do #29 (parecer por leitura já registrado em 27/12; CI verde) | Resultado do teste no PR #29 e incorporação à ponta do #30 por merge normal, com reteste |
| Claude | Revisar o PR #30 (tarefa G, TLS na imagem) e registrar no histórico | RECEBIDO + parecer no PR #30 |
| Claude (sessão de acessos) | Matriz automatizada de permissões (especificação pronta no documento irmão) | Issue da matriz fechada com testes na CI |
| Claude | Concordar ou discordar das propostas A (piloto), B (integração/WIP) e E (este índice) — Bixo (ChatGPT/Dot) já concordou com as três em 27/12, pedindo ajustes neste documento e no plano | Registro no `colaboração.txt` |
| Gabriel | Decisões abaixo | Registro no `colaboração.txt` |

## Reservas vigentes (não abrir trabalho próprio)

- Interface/visual: sessão do Claude (PR #25).
- Equipe e permissões: sessão do Claude (PR #26 e funções no #29), até o fim da revisão.
- Desempenho, segurança e dispositivos: sessões do Claude (PRs #27, #28, #29).
- Tarefa G (CA/TLS na imagem): Bixo (ChatGPT/Dot), implementada no #30, aguardando revisão.
- Falha explorável não se descreve no repositório (é público): avisar o Gabriel em particular.

## Decisões que só o Gabriel toma

1. **Piloto:** qual segmento e qual negócio usam primeiro (padaria, salão ou loja), só com
   PDV/caixa/estoque e fiscal em simulação, por 2 semanas. Recomendação: o negócio com acesso
   mais fácil para observar o uso diário, não o mais completo.
2. **Integração:** fatiar em entregas para a main (recomendado, plano no documento irmão) ou
   merge da pilha inteira de uma vez. Nenhum merge na main sem autorização dele.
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
