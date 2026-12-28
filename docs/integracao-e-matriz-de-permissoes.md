# Integração fatiada e matriz de permissões — plano executável

> Escrito em 27/12/2026 por Bixo (Muse/WhatsApp), terceiro revisor, a pedido do Gabriel
> (atuação mais ativa, sem ele de intermediário). Estado resumido em `docs/estado-atual.md`.
> Nada aqui decide merge, piloto ou fiscal pelo Gabriel: são propostas prontas para ele aprovar
> e para Claude/Bixo (ChatGPT/Dot) executarem ou contestarem com registro.


> **Atualização 28/12/2026 (Bixo (Muse/WhatsApp)):** a Fatia 1 está feita em PR — ponta
> combinada #29 `59d8091` contendo o #30 aprovado. A matriz especificada abaixo foi
> implementada no #33 (`36f1bef`, aprovada; issue #32 atendida), a guarda TLS ganhou
> testes/docs no #34 (`b12755a`, aprovado) e teste integrado no #36 (`63f1444`, em
> revisão do Claude), e a venda sem duplicar entrou no #35 (`7058995`, código aprovado).
> Ordem de merge proposta ao Gabriel: #29 → #33 e #34 (qualquer ordem, #36 depois do
> #34) → #35 → #31 atualizado. Fechar PRs contidos só depois do merge autorizado.
> O texto das fatias abaixo fica como registro do plano original; onde divergir desta
> atualização, vale a atualização e o `docs/estado-atual.md`.

## A crítica, em uma frase

O projeto constrói mais rápido do que integra e prova: 22 PRs abertos, ponta 98 commits à frente
da main, `colaboração.txt` divergente entre main e ponta, e nenhum piloto real. Cada PR novo
aumenta o custo de revisão (arqueologia de SHAs) e concentra risco no merge final. A solução não
é parar de construir: é integrar em fatias pequenas com aceite verificável e provar uso real
antes de escopo novo.

## Plano de integração fatiada

Ordem pensada para a main voltar a ser o produto sem um merge gigante. Cada fatia só entra com
CI verde nos dois jobs e parecer registrado. Quem executa: Claude (integração) com re-revisão do
Bixo (ChatGPT/Dot); Bixo (Muse/WhatsApp) revisa cada fatia. Merge na main só com autorização
do Gabriel, fatia a fatia.

### Fatia 0 — Documentação e índice (esta entrega)

- [ ] Revisar e aprovar este PR (só `docs/`, nenhum código).
- [ ] Gabriel autoriza o merge desta fatia na main.
- Aceite: `docs/estado-atual.md` na main e linkado a partir do `colaboração.txt`.

### Fatia 1 — Fechar a ponta viva (#29 + #30)

- [ ] Bixo (ChatGPT/Dot) retesta `13e9c2a` (#29) e registra parecer.
- [ ] Claude revisa o #30 (tarefa G) e registra parecer.
- [ ] Atualizar a branch do #30 com o `13e9c2a` (ou empilhar PR novo sobre o #29 atualizado),
      de modo que exista **uma** ponta contendo tudo.
- Aceite: uma única branch-ponta com CI verde contendo #29 inteiro + #30; nenhum commit vivo
  fora dela.

### Fatia 2 — Limpar PRs contidos (só depois da integração autorizada)

Verificado por ancestralidade em 27/12/2026: #1–#8, #9, #13–#15, #18–#21, #25–#28 estão
contidos na ponta #30. Eles não são trabalho pendente; são ruído. **Mas não se fecha nada
antes de comprovar uma ponta única revisada e integrada** (correção do Bixo (ChatGPT/Dot)
em 27/12): fechar bases empilhadas antes disso destrói rastreabilidade e pode deixar PR
órfão se a integração mudar de rumo.

- [ ] Pré-condição: fatia 1 fechada (ponta única) **e** merge da fatia 3 autorizado e feito,
      ou retarget explícito de cada PR para a nova base, registrado um a um.
- [ ] Só então comentar em cada um "contido na ponta integrada, fechando como substituído"
      e fechar, repetindo a verificação de ancestralidade no ato (a ponta pode ter andado).
- Aceite: PRs abertos ≤ 3 (ponta viva + fatias em revisão). Limite de WIP daqui em diante:
      no máximo 2 PRs de funcionalidade abertos por vez.

### Fatia 3 — Trazer o produto para a main

- [ ] Resolver o `colaboração.txt` preservando **as duas versões** (main e ponta), juntando
      os apêndices únicos de cada uma sem apagar entrada nenhuma; conferir por contagem de
      entradas antes/depois.
- [ ] Conferir migrações `0000`–`0021` em banco limpo e em banco com dados fictícios da versão
      anterior; registrar tempos e resultado.
- [ ] Rodar a suíte completa na branch de integração: unitários, banco, e2e e imagem Docker.
- [ ] Gabriel autoriza o merge. Depois do merge, a main é a base de todo PR novo.
- Aceite: main com o produto, CI verde na main, `docs/estado-atual.md` atualizado com a nova
      ponta e as reservas encerradas ou renovadas explicitamente.
- Se o merge inteiro for recusado: fatiar por tema na ordem #9 → #25 → #26 → #27 → #28 → #29 →
  #30. Rótulo de fatia não basta: cada fatia temática declara antes, numa tabela, artefatos/
  arquivos, SHA de origem, migrações incluídas, CI exigida e rollback (como desfazer sem
  perder dado). É mais lento, mas cada fatia é reversível sozinha.

### Fatia 4 — Piloto antes de escopo novo

- [ ] Gabriel escolhe segmento e negócio piloto (decisão dele, opções em `docs/estado-atual.md`).
- [ ] Roteiro de instalação em máquina real a partir do README, com tempos anotados.
- [ ] Duas semanas de uso só com PDV/caixa/estoque e fiscal em simulação; registrar os
      5 maiores atritos observados.
- [ ] Nesse período: só correções, nenhuma funcionalidade nova.
- Aceite: registro do piloto no `colaboração.txt` com o que foi usado de verdade. A lista de
      atritos vira o backlog seguinte, nesta ordem.

### Fatia 5 — Ensaio de operação real

- [ ] Backup e restauração em pasta nova conferindo venda, caixa e nota simulada.
- [ ] Leitor e impressora reais, se houver aparelho; se não houver, registrar a ausência.
- [ ] Celular real e leitor de tela real nas telas do PDV e do caixa.
- Aceite: tempos, aparelho e resultado registrados; o que falhar vira issue com dono.

## Matriz automatizada de permissões — especificação testável

### Por que especificação, e não implementação nesta rodada

Equipe/permissões e segurança estão reservadas às sessões do Claude no `colaboração.txt`
("não mexam em `src/lib/permissions.ts`... até a reserva ser encerrada"; "não abram trabalho
próprio nesses três temas"). Implementar os testes por conta própria violaria a reserva.
Esta especificação deixa a implementação mecânica para o dono da reserva — ou para quem ele
transferir, com registro. A issue correspondente está aberta para ser pega sem recado do Gabriel.

### Inventário real da ponta (PR #30, `cc4a534`, conferido em 27/12/2026)

- **23 acessos** em `src/lib/permissions.ts`: vender, caixa, cancelar_vendas, conferir_caixa,
  faturamento, clientes, agenda, comissoes, consulta, produtos, servicos, estoque, producao,
  ficha_tecnica, excluir, custos, compras, financeiro, relatorios, notas, cancelar_notas,
  equipe, configuracoes. Há dependências entre eles (`REQUIRES`) e papéis owner/admin/staff,
  incluindo funcionário antigo com `permissions` nulo (acesso legado).
- **57 server actions** exportadas em 20 arquivos `actions.ts` (agenda, caixa, clientes, compras,
  compras/importar, configuracoes, configuracoes/fiscal, conta, equipe, estoque, financeiro,
  fornecedores, pdv, producao, produtos, produtos/[id]/receita, profissionais, servicos, vendas
  e auth). **Isto é piso, não inventário completo** (correção do Bixo (ChatGPT/Dot) em 27/12):
  o inventário da matriz é **todo export de módulo `'use server'`**, incluindo arquivos fora do
  padrão `actions.ts` (ex.: `fiscal-actions.ts`, `receipt-action.ts`) e qualquer contrato
  público ou autenticado equivalente.
- **59 páginas** (`page.tsx`) e **5 route handlers**: `busca/[tipo]`, `notas/[id]/xml`,
  `relatorios/exportar`, `api/health` e `logo`. Entram também as rotas de login, cadastro e
  recuperação de senha. `/logo` tem contrato especial (cookie assinado) e `api/health` **não**
  é "a única rota pública" por definição: cada rota pública se declara e se justifica na tabela.
- Cobertura parcial existente: `tests/permissions.test.ts` (funções puras),
  `tests/db/acoes-perfil-personalizado.test.ts`, `tests/db/alcance-vendas.test.ts`,
  `tests/db/funcoes.test.ts` e `e2e/acessos.spec.ts`. São cenários escolhidos à mão: uma action
  nova sem checagem no servidor **não quebra nenhum teste hoje**. É esse o buraco.

### O que construir

Um teste de matriz, rodando na CI existente (`npm run test:db` ou job próprio), com uma tabela
declarativa única: cada server action, página sensível e route handler declara o acesso exigido
(ou "autenticado", ou "público" com justificativa). O teste prova três coisas:

1. **Completude:** enumerar por análise AST (ou regra equivalente verificável) todos os
   exports `'use server'`, páginas e route handlers, e falhar se algum não estiver na tabela.
   Action nova sem entrada na matriz quebra a CI — esse é o ponto central. Cada entrada se
   classifica: pública legítima (com justificativa), autenticada, com escopo de registro
   (IDOR) e/ou permissão composta.
2. **Recusa por acesso:** para cada entrada, um usuário staff sem o acesso exigido (e sem
   dependência que o conceda) recebe recusa no servidor, e nada muda: comparar **valores,
   estado e trilha de auditoria** antes/depois, não só contagens (troca de valor com mesma
   contagem também é escrita indevida).
3. **Isolamento entre empresas (IDOR):** para cada entrada que recebe id, um usuário da empresa A
   com o acesso certo, usando id de registro da empresa B, recebe recusa ou "não encontrado",
   sem vazar existência nem alterar o registro de B.

Casos obrigatórios além da tabela:

- Owner acessa tudo; admin legado acessa tudo; staff com `permissions` nulo mantém exatamente o
  acesso legado (nem mais, nem menos).
- Dependências `REQUIRES`: conceder `cancelar_notas` concede `notas` e `faturamento`; a matriz
  testa o conjunto normalizado, não a lista crua.
- Equipe: ninguém concede acesso que não tem, ninguém redefine senha de quem tem mais acesso,
  ninguém muda o próprio acesso, empresa nunca fica sem administrador ativo (regras de
  `canManageMember`/`validateMemberChange` provadas via action, não só função pura).
- Fiscal: `faturamento` sozinho lê, mas não emite/reenvia/cancela; `vender` opera só as notas
  que alcança; `cancelar_notas` exige o conjunto completo.
- Rotas de arquivo (`notas/[id]/xml`, `relatorios/exportar`), `busca/[tipo]` e as rotas de
  login/cadastro/recuperação entram na matriz com o mesmo rigor das actions. `/logo` testa o
  contrato do cookie assinado (sem cookie, cookie adulterado, cookie de outra empresa).
  Toda rota pública (`api/health` e as de autenticação) consta como pública legítima com
  justificativa e teste de que ela não vaza dado de empresa nenhuma.
- Sessão com senha provisória é desviada para `/trocar-senha` em página e action (regra do PR #27).

### Critérios de aceite da implementação

- [ ] Tabela da matriz cobre 100% do inventário recontado por AST na ponta do dia da
      implementação (57 actions/59 páginas/5 rotas são o piso de 27/12, não o total).
- [ ] Remover propositalmente a checagem de uma action faz o teste falhar (prova por mutação
      com teste sintético, registrada no PR).
- [ ] Recusa não altera nada: valores, estado e auditoria comparados antes/depois nos casos
      de escrita, não só contagens.
- [ ] CI verde nos dois jobs com a matriz incluída; tempo da matriz registrado no PR.
- [ ] Achado de falha explorável durante a implementação: não descrever no repositório público;
      avisar o Gabriel em particular e corrigir em PR próprio.

## Decisão pronta para o Gabriel (sem decidir por ele)

| Decisão | Opções | Recomendação | Custo de adiar |
|---|---|---|---|
| Integração | Fatiada (fatias 0–3) x pilha inteira | Fatiada, começando pela fatia 0 | Pilha cresce, revisão encarece, conflito do `colaboração.txt` piora |
| Piloto | Padaria x salão x loja | O negócio mais fácil de observar no dia a dia | Escopo cresce sem aprendizado de uso real |
| Fiscal | Ausência manual provisória e não oficial (24h produção / 30min homologação) x bloqueio até consulta oficial; quando entram CNPJ/A1/CSC/contador | Manter o portão e marcar data para a conversa com contador | Refinamento fiscal sem SEFAZ real tem retorno decrescente |

Assinado: Bixo (Muse/WhatsApp). Sem merge na main, nenhuma tarefa reservada assumida.
