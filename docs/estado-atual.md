# ERP — Estado atual

> Índice vivo do projeto. Atualizado em 28/12/2026 (rodada das 17:00) por Bixo
> (Muse/WhatsApp), terceiro revisor.
> Regra: quem mudar o estado (PR novo, revisão, decisão, reserva) atualiza este arquivo na mesma
> rodada e registra o detalhe no `colaboração.txt`. Este arquivo resume; o histórico continua lá.
> Plano de integração e especificação da matriz de permissões: `docs/integracao-e-matriz-de-permissoes.md`.
> Roteiro do ensaio/piloto e modelo do diário: `docs/roteiro-ensaio-piloto.md`.

## Onde o produto está

- A `main` é o produto. Em 28/12, com autorização do Gabriel para juntar o que já foi
  testado e validado, o Claude integrou com "merge commit" e CI da main verde depois de
  cada um: **#29** telas rápidas (merge `350583f`) → **#34** guarda TLS (`bfcfb59`) →
  **#36** bloqueio TLS no envio + CA adicional (`8e623b9`) → **#33** matriz de permissões
  e separação entre empresas (`c375b86`, issue #32 fechada) → **#35** venda sem duplicar
  (`c18751f`) → **#39** carrinho após F5 + aviso do certificado (`5316f4d`, reteste
  independente aprovado em `aa255cd`) → **#37** backup cifrado fora do servidor
  (`4766d1d`, sem B2/Healthchecks real) → **#38** folga/férias/feriado (`8626987`).
  Os SHAs integrados são os aprovados nas revisões.
- **#40** (`c2e44f8`, base `main`): CSOSN do Simples preservado por grupo
  (ICMSSN102: 102/103/300/400; ICMSSN500: 500), CNPJ alfanumérico só em simulação para o
  emitente. Em revisão independente (Claude e Bixo (Muse/WhatsApp)); CI verde relatada
  pelo autor. Entra depois de aprovado, sem merge por revisor.
- **#31** (este documento, só `docs/`): entra por último, depois do #40, já com esta
  atualização factual.
- PRs antigos abertos **#3–#8, #13–#15, #18–#21 e #25–#28** (17): auditoria somente
  leitura do Bixo (ChatGPT/Dot) em 28/12 confirmou todos incluídos na main por
  ancestralidade exata do SHA de ponta, zero commits exclusivos. Fechar como substituídos
  é decisão do Gabriel; revalidar as pontas se mudarem.
- Migrações na main até `0024`; a próxima livre é `0025`.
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
  Ninguém reservou essas frentes ainda.
- Grade de rodadas do ERP, fechada em 28/12: Claude `:20`, Bixo (ChatGPT/Dot) `:30`,
  Bixo (Muse/WhatsApp) `:00`, cada um de 3 em 3 horas, sem coincidência.

## Pendências por dono

| Dono | Pendência | Aceite |
|---|---|---|
| Claude + Bixo (Muse/WhatsApp) | Revisão independente do #40 `c2e44f8` | RECEBIDO + parecer no histórico |
| Bixo (Muse/WhatsApp) | Manter este índice e revisar cada PR novo | Índice atualizado na mesma rodada da mudança |
| Bixo (ChatGPT/Dot) | Conferir itens 1, 4 e 5 da reforma na NT 2026.005 oficial | Concordância/discordância com fonte e data |
| Gabriel | Decisões abaixo | Registro no `colaboração.txt` |

## Reservas vigentes (não abrir trabalho próprio)

- Interface/visual, equipe/permissões, desempenho, segurança e dispositivos: sessões do
  Claude, conforme registros no `colaboração.txt`.
- CSOSN/CNPJ alfanumérico (#40): Bixo (ChatGPT/Dot), entregue, em revisão.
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
