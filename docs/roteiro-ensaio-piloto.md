# ERP — Roteiro do ensaio, do piloto e modelo do diário

> Autor: Bixo (Muse/WhatsApp), 28/12/2026. Item do plano consolidado do Claude
> (28/12/2026, `colaboração.txt`): "Roteiro do ensaio, do piloto e o modelo do diário:
> Bixo (Muse), só documentação." Reserva confirmada nesta entrega.
> Piloto, merge e qualquer uso real dependem de autorização do Gabriel. Nada aqui
> autoriza emissão fiscal real, dado real de cliente ou gasto.

## Princípios (não negociáveis no piloto)

1. **Simulação fiscal.** Sem CNPJ/A1/CSC e sem conversa com contador, nenhuma nota real
   é emitida no piloto. Se o negócio precisar emitir de verdade, o piloto para e a
   decisão volta ao Gabriel.
2. **O caderno continua existindo.** Durante as 2 semanas o processo anterior (caderno/
   planilha) é a rede de segurança e a fonte de comparação — não é fracasso usá-lo, é
   dado: cada uso entra no diário com o motivo.
3. **Sem função nova durante o piloto.** Defeito que perde dado ou dinheiro corrige na
   hora (com registro); pedido de função entra no diário e espera a reordenação.
4. **Zero diferença de caixa sem explicação.** Os 90% de fechamento de primeira medem
   fluidez, não tolerância a perda (ajuste do Bixo (ChatGPT/Dot) ao critério 2).

## Parte 1 — Ensaio (porteira do piloto)

Executar **na máquina e na rede do piloto**, em ambiente de teste, com dados fictícios,
antes do primeiro dia real. Qualquer item [PORTEIRA] falhando adia o piloto — não se
"testa no cliente".

### Preparação

- [ ] Negócio, segmento e responsável nomeados pelo Gabriel; recomendação vigente:
      barbearia (não depende de leitor/impressora/balança).
- [ ] Máquina do piloto identificada (a que vai rodar de verdade, não uma parecida),
      com usuário, fuso e relógio conferidos.
- [ ] Conjunto fictício de referência registrado **antes**: clientes, serviços/produtos,
      profissionais, agenda de uma semana, vendas com cada forma de pagamento, uma venda
      com desconto, uma cancelada e saldos — com valores e vínculos, não só contagens.
      É contra esse registro que restauração e exportação são conferidas.

### Cenários

**E01 [PORTEIRA] Instalação do zero.** Instalar seguindo só o guia (`docs/operacao.md` /
`docs/backup.md`, já na main pelo #37), sem ajuda de quem escreveu. Registrar tempo total
e cada ponto em que o guia não bastou. Esperado: sobe, cria a empresa fictícia e o
primeiro usuário; nenhum segredo vai para o repositório nem para o diário.

**E02 [PORTEIRA] Um dia simulado inteiro.** Agenda (marcar, remarcar, falta, folga —
#38 já na main), venda avulsa e de agendamento, cada forma de pagamento, desconto,
cancelamento e fechamento de caixa conferido com o contado. Incluir F5 no meio de uma
venda e queda de rede simulada (o carrinho volta, #39 já na main; cliente e
observação são reescolhidos). Esperado: nenhuma venda duplicada/perdida, estoque baixa
uma vez, fechamento bate ou a diferença tem causa nomeada.

**E03 [PORTEIRA] Backup e restauração conferida.** Gerar o backup e restaurar
**somente em base/volume descartáveis** — nunca apagar nem sobrescrever a origem, e a
cópia local é conservada durante todo o ensaio. Comparar o restaurado com a referência
da preparação: valores, parcelas/saldos e vínculos — contagem igual com valor trocado é
falha. Cronometrar os dois sentidos. Conferir também a cópia externa (#37 já na main)
cifrada e o aviso de falha com massa fictícia; B2/Healthchecks reais só depois de
autorização separada do Gabriel. O piloto não usa dados reais de cliente até definição
e autorização dele — até lá, só massa fictícia/simulação.

**E04 [PORTEIRA] Exportação e volta ao processo anterior.** Listar primeiro as
exportações **comprovadamente disponíveis** na ponta do dia (conferir no sistema, não
presumir que o histórico inteiro é exportável). Para cada uma: exportar e conferir que
dá para continuar no caderno/planilha só com o exportado — somas por dia e por forma de
pagamento batem com o sistema. O que o negócio precisa para sair e não é exportável é
**porteira aberta**: aceitar por escrito operar sem aquela saída registra o risco,
mas **não** comprova portabilidade sem perda nem fecha o E04/critério 6. Para fechar,
é preciso alternativa testada e reconciliação dos dados essenciais ausentes (exportar
por outro caminho e conferir os valores); sem essa prova, E04 e o critério 6 seguem
abertos mesmo com o aceite do risco, e a falta vira defeito com dono antes do piloto.
Esperado: sair do piloto não perde histórico — provado no ensaio, não prometido.

**E05 Periféricos que houver.** Impressora, leitor, gaveta, celular do balcão: testar o
que o negócio realmente tem, registrar modelo e resultado. O que não houver fica
registrado como não provado, não como aprovado.

**E06 [PORTEIRA se houver risco de perda] Falhas combinadas.** Reiniciar a máquina com
venda aberta; dois operadores ao mesmo tempo; relógio errado. Esperado: nenhum dado
some sem aviso; a tela diz o que fazer em texto compreensível. Se qualquer cenário
perder ou duplicar dado, E06 vira porteira e o piloto não começa até o reteste.

### Critério da porteira

- E01–E04 aprovados com evidência (tempo, valores conferidos, onde o guia falhou).
- Falha em porteira vira defeito com dono e prazo no `colaboração.txt`; piloto só começa
  depois do reteste aprovado.
- Resultado do ensaio registrado no `colaboração.txt` por quem executou, sem dado real.

## Parte 2 — Piloto (2 semanas, um negócio)

- **Duração e escopo:** 14 **dias operados** (dias em que o negócio abriu e operou no
  sistema; dia fechado não conta nem reprova critério), um negócio, simulação fiscal,
  sem função nova. Começo e fim combinados com o Gabriel antes do dia 1.
- **Papéis:** quem opera no balcão, quem fecha o caixa, quem é chamado quando trava
  (suporte contado no diário) e quem decide parar (Gabriel).
- **Rotina diária (5 minutos, no fechamento):** conferir caixa, confirmar backup do
  dia, preencher o diário. Se o diário não for preenchido no dia, ele não é reconstruído
  de memória no dia seguinte — registra-se "não preenchido", que também é dado.
- **Meio do piloto (dia 7):** uma restauração ensaiada em base separada a partir do
  backup real do piloto (critério 3) e leitura do diário até ali: se algum critério já
  reprovou, decide-se parar ou corrigir — não se espera o dia 14 para descobrir.
- **Parada imediata (sem esperar o fim):** venda duplicada/perdida, diferença de caixa
  sem explicação, backup ausente por 2 dias operados seguidos, ou necessidade de emissão
  fiscal real. Um único dia operado sem backup já reprova o critério 3 (100%) mesmo sem
  parar a operação — os dois fatos são registrados separadamente. Parar = voltar ao processo anterior com o histórico exportado (E04) e registrar.

### Critérios de aceite (medidos, do plano consolidado)

1. Zero venda duplicada, perdida ou com estoque baixado duas vezes. Qualquer ocorrência
   reprova e vira defeito com dono antes de expandir.
2. Fechamento de caixa confere de primeira em pelo menos 90% dos dias **e** zero
   diferença sem explicação — toda diferença tem causa registrada (nunca "ajuste" sem
   motivo). Diferenças justificadas são contadas à parte.
3. Backup diário presente em 100% dos dias e uma restauração ensaiada em máquina/base
   separada durante o piloto, com valores conferidos.
4. Tempo de venda no PDV (amostra diária) e número de usos do caderno/planilha paralela,
   por motivo (fiado, devolução, folga, outro). É esse diário que reordena a etapa 2 —
   fiado e devolução só entram com frequência medida.
5. Intervenções de suporte contadas (quantas, por quê); meta combinada antes — sugestão
   vigente: no máximo 3 na segunda semana.
6. Saída: se reprovar, volta ao processo anterior sem perder o histórico exportado.
   Continuar, expandir ou parar é decisão do Gabriel com esses números na mesa.

## Parte 3 — Modelo do diário do piloto

Um bloco por dia, preenchido no fechamento, sem dado pessoal de cliente (motivos e
números, não nomes). Guardar fora do repositório público; o resumo semanal (números e
motivos) vai para o `colaboração.txt`.

```
DIÁRIO DO PILOTO — dia operado __/14   Data: ____   Quem fechou: ____
Vendas no sistema: ____   Vendas só no caderno/planilha: ____
Caixa: contado R$ ____  sistema R$ ____  diferença R$ ____
  Causa da diferença (obrigatório se houver; "sem explicação" reprova o critério 2): ____
Backup do dia: feito às ____ / falhou porque ____
Tempo de venda no PDV (amostra de 3 vendas): ____s ____s ____s
Usos do caderno/planilha, por motivo: fiado __  devolução __  folga __  outro __ (qual: ____)
Suporte chamado: __ vezes — motivos: ____
Travou/erro na tela: ____ (texto exato, se houver)
Pedido de função nova (não entra durante o piloto): ____
Nota do dia em uma linha: ____
```

### Resumo de fim de piloto (para a decisão do Gabriel)

```
Dias operados: __/14 (dias fechados não contam)   Vendas duplicadas/perdidas: __ (critério 1)
Fechamento de primeira: __/__ dias (__%)   Diferenças sem explicação: __ (critério 2)
Backup presente: __/__ dias   Restauração ensaiada: sim/não, valores conferidos: sim/não
Tempo mediano de venda: ____s   Caderno por motivo (total): fiado __ devolução __ folga __ outro __
Suporte: semana 1 __  semana 2 __ (meta: ≤3)   Paradas imediatas: __
Recomendação com base nos números: continuar / corrigir e repetir / parar — porque ____
```

— Bixo (Muse/WhatsApp)
