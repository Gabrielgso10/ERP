# ERP para pequenos negócios

Sistema de gestão (SaaS multi-empresa) para padarias, salões de beleza, barbearias e pequenos comércios.
Nome provisório do produto: **Gestão Fácil** (troque em `src/lib/config.ts`).

Versão **1.0** em revisão. Use simulação para testes. A emissão fiscal real ainda depende de revisão da contingência e homologação autorizada. Consulte `docs/nota-fiscal.md`.

## O que já tem

- Cadastro de empresa + login (cada empresa só enxerga os próprios dados)
- **Equipe e acessos** (`/equipe`): o administrador cadastra os usuários com senha provisória (a pessoa cria a dela no
  1º acesso), escolhe a função e os acessos, desativa, restaura senha e desbloqueia quem errou demais. Mudar os acessos
  vale no próximo clique; desativar derruba a sessão na hora.
  **Minha conta** (`/conta`): trocar nome e senha, gerar o código de recuperação (administrador) e sair de todos os aparelhos
- **Funções** (`/equipe/funcoes`): o sistema não traz cargos prontos. A empresa cadastra as próprias funções com os acessos de
  cada uma; escolher a função no cadastro da pessoa já marca os acessos, que podem ser ajustados só para ela.
  Regras em `src/lib/permissions.ts`; cada tela e cada ação confere no servidor
- **Nota fiscal com emissor próprio** (sem tarifa por nota): NFC-e direto na SEFAZ e NFS-e nacional, configurada em
  Configurações > Nota fiscal (dados da empresa, certificado A1 cifrado, CSC, CFOP/CSOSN/NCM padrão e código do
  serviço). Emite pela tela da venda ou sozinho no PDV, cancela com justificativa, baixa o XML e lista as notas do
  período em **Notas fiscais**. Ambientes: simulação (treino, sem certificado), homologação e produção
- **Cupom para impressão** (80 mm) de cada venda; com NFC-e autorizada vira o DANFE NFC-e com chave e QR Code
- **Cadastro inicial por tipo de negócio** (`/configurar`): padaria, salão, barbearia, loja ou outro. O segmento
  liga os módulos certos (agenda só para quem trabalha com hora marcada), cria categorias de produtos, serviços e
  contas e, se quiser, cadastros de exemplo (pães e salgados na padaria, corte e barba na barbearia...)
- **Configurações** (conforme o acesso): liga e desliga módulos (produtos, compras, produção, serviços, agenda, financeiro, relatórios),
  troca os nomes das telas ("Barbeiros", "Fregueses", "Cabeleireira"...) e gerencia as categorias.
  Tudo que muda por segmento está em `src/lib/segments.ts`
- **Histórico do cliente**: total gasto, ticket médio, última visita, o que mais leva, compras, atendimentos
  (com faltas e profissional preferido), contas em aberto e **aniversário** com idade e link de parabéns no
  WhatsApp; lista de aniversariantes em Clientes e no painel
- Cadastros de **clientes** (CPF/CNPJ validado, inclusive CNPJ alfanumérico), **produtos** (preço, custo, estoque, estoque mínimo, EAN, NCM) e **serviços** (preço, duração)
- Painel com contadores, vendas do dia e alerta de estoque baixo
- **PDV (ponto de venda)**: carrinho com produtos e serviços, leitor de código de barras (`3*789...` para quantidade),
  produtos por KG, cliente opcional, desconto, pagamento dividido (dinheiro, Pix, débito, crédito, outro) e troco
- **Crediário** (módulo, em todos os segmentos): no PDV, parte ou toda a venda pode ficar em até 24 parcelas mensais no
  nome do cliente, fora do cartão. A tela **Crediário** mostra quem deve e quem está em atraso, recebe parcela inteira ou
  parcial (com juros ou desconto), desfaz recebimento errado e abre um lembrete no WhatsApp. As parcelas saem no cupom
- **Baixa de estoque** automática na venda, com histórico em `stock_movements`; cancelar a venda devolve o estoque
- **Caixa**: abertura com fundo de troco, sangria/suprimento, fechamento com dinheiro contado x esperado e relatório
- **Agenda (só salão e barbearia)**: profissionais com expediente semanal e intervalo de almoço, grade do dia por
  profissional, agendamento com um ou mais serviços (a duração vem do cadastro), sugestão de horários livres,
  status (agendado, confirmado, atendido, faltou, cancelado), link de confirmação por WhatsApp e
  **"Cobrar no PDV"**, que abre o PDV com cliente e serviços no carrinho e marca o agendamento como atendido
- **Vendas**: lista com filtro por data e por caixa, total e ticket médio, detalhe e cancelamento com motivo
- **Financeiro** (conforme o acesso): contas a pagar e a receber com categoria, fornecedor/cliente, parcelamento
  ou repetição mensal (conta fixa), baixa rápida ou com juros/desconto, desfazer baixa e **fluxo de caixa**
  diário (vendas + recebidos − pagos, com previsão do que está em aberto e despesas por categoria)
- **Relatórios de faturamento** (conforme o acesso): por dia, produto, serviço, profissional e forma de pagamento,
  com atalhos de período, comparação com o período anterior e **exportação CSV** (abre no Excel)
- **Arquivo para o contador** (Relatórios e Lista de notas): escolhe o mês e baixa uma planilha do Excel com receita de
  mercadorias e de serviços, com e sem nota, por dia, por venda, por produto (NCM, CFOP e CSOSN), notas e canceladas.
  Havendo notas de produção no mês, sai um ZIP com a planilha e os XMLs. A venda conta inteira no dia em que foi feita.
  O XML da NFC-e é o assinado, guardado na emissão, sem o recibo de autorização (o protocolo vai na planilha)
- **Compras e fornecedores** (conforme o acesso): cadastro de fornecedores, pedido de compra (com frete e desconto
  rateados no custo) e **entrada de mercadoria**, que soma no estoque, recalcula o **custo médio** e gera as
  **contas a pagar** (à vista ou parcelado a cada N dias, ex.: boleto 28/56). Estornar a compra tira do estoque
  e apaga as contas em aberto. "Comprar o que está acabando" monta o pedido com os produtos no estoque mínimo
- **Estoque** (conforme o acesso): posição com valor parado em estoque, filtros por categoria/insumo/estoque baixo,
  **inventário** (contagem física por categoria), **ajuste com motivo** (perda, uso interno, correção, com
  observação obrigatória) e **histórico de movimentações** com saldo depois de cada uma e a origem (venda,
  compra, produção, inventário). O estoque não é mais editado direto no cadastro do produto
- **Produção e ficha técnica** (padaria): receita de cada produto com rendimento e insumos, custo por unidade,
  margem e preço sugerido; a produção baixa os insumos e dá entrada no produto pronto com o custo apurado.
  Insumos (farinha, fermento...) ficam fora do PDV
- **Painel**: números de hoje (faturamento, agenda, a receber/pagar e atrasados) e do mês (faturamento vs.
  mês passado, despesas, resultado e previsão, gráfico por dia e mais vendidos)

## Stack

| Camada | Escolha | Por quê |
| --- | --- | --- |
| App | Next.js 16 (App Router, Server Actions) + React 19 | Front e back no mesmo projeto, fácil de hospedar |
| Banco | PostgreSQL 16 | Robusto, barato, padrão de mercado |
| ORM/migrações | Drizzle ORM + drizzle-kit | SQL explícito, tipado, migrações versionadas em `drizzle/` |
| Login | Sessão própria em cookie httpOnly (JWT assinado com `jose`) + senhas com `bcryptjs` | Simples, sem dependência externa; dá para trocar por Auth.js depois |
| Validação | Zod | Mesmas regras no servidor e nos testes |
| Estilo | Tailwind CSS 4 | Rápido de evoluir |
| Testes | Vitest + Playwright | Regras de negócio (dinheiro, CPF/CNPJ, notas, permissões) e fluxos no navegador |
| Nota fiscal | NFeWizard (`@nfewizard/nfce` e `/nfse`) | Assina e envia direto para SEFAZ/Sefin, sem tarifa |

### Multi-empresa (multi-tenant)

Banco único com coluna `company_id` em todas as tabelas de negócio. A empresa vem **sempre da sessão no servidor**
(`requireSession()` em `src/server/auth.ts`), nunca do formulário, e toda consulta, alteração e exclusão filtra por ela.

## Custos: tudo gratuito

O projeto foi montado para rodar sem mensalidade de terceiros:

- **Software**: só bibliotecas open source; banco PostgreSQL.
- **Nota fiscal**: emissor próprio (NFC-e direto na SEFAZ, NFS-e direto no emissor nacional do governo),
  sem tarifa por nota. Ver `prototipos/fiscal` e `docs/emissao-fiscal-comparativo.md`.
  O único custo fiscal é do próprio cliente: o certificado digital A1 dele (~R$ 100 a 250/ano).
- **Hospedagem**: servidor Always Free da Oracle Cloud com Docker (`docker-compose.prod.yml`), HTTPS grátis
  com Caddy/Let's Encrypt e backup diário cifrado, enviado para fora do servidor. Ver `docs/hospedagem-gratuita.md` e `docs/backup.md`.
  Vercel Hobby não serve: o plano grátis proíbe uso comercial.

## Rodando localmente

Pré-requisitos: Node 22+ e Docker (ou um Postgres próprio).
Para emitir em Homologação ou Produção fora do Docker, o servidor também precisa do programa `openssl` no PATH
(no Windows, vem com o Git for Windows em `C:\Program Files\Git\usr\bin`). A Simulação não precisa dele.

```bash
cp .env.example .env          # ajuste AUTH_SECRET
docker compose up -d          # sobe o Postgres
npm ci                        # não precisa de Java (ver vendor/xsd-schema-validator-stub)
npm run db:migrate            # cria as tabelas
npm run dev                   # http://localhost:3000
```

Acesse `/cadastro` para criar a primeira empresa.

### Produção (servidor gratuito)

```bash
cp .env.producao.example .env      # senha do banco, AUTH_SECRET, FISCAL_SECRET e DOMINIO
docker compose -f docker-compose.prod.yml up -d --build
```

Sobe Postgres, aplica as migrações, o app e o Caddy (HTTPS). Detalhes em `docs/hospedagem-gratuita.md`;
atualização, backup, restauração e monitoramento em `docs/operacao.md`.
Impressora térmica, leitor de código de barras, gaveta e teclas do PDV em `docs/aparelhos.md`.

O GitHub Actions (`.github/workflows/ci.yml`) roda lint, testes, build, testes de ponta a ponta e a imagem Docker em
cada pull request.

### Scripts

- `npm run dev` / `npm run build` / `npm start` (servidor local; a imagem Docker gera o modo standalone sozinha)
- `npm test` — testes de regra de negócio (Vitest)
- `npm run test:e2e` — testes de ponta a ponta no navegador (Playwright; rode `npm run build` antes e tenha o Postgres
  descartável migrado em `DATABASE_URL`). Cobrem cadastro, caixa, venda, nota em simulação, cupom, equipe, sessão revogada e bloqueio de login. O teste que tenta contato externo com a homologação exige autorização específica e `E2E_HOMOLOGACAO=1`. O ensaio do painel usa dados fictícios diretamente no mesmo banco da aplicação. Use `E2E_BASE_URL=http://localhost:3000` (não `127.0.0.1`), com o app iniciado com `INSECURE_COOKIES=1`.
- `npm run typecheck` / `npm run lint`
- `npm run db:generate` — gera migração após mudar `src/db/schema.ts`
- `npm run db:migrate` — aplica migrações
- `npm run db:studio` — interface para ver o banco

### Regras de venda (decisões provisórias)

- Só vende com o caixa aberto, e só existe um caixa aberto por empresa.
- Os preços vêm sempre do cadastro no servidor; o navegador só manda itens e quantidades.
- A venda **não é bloqueada** se o estoque ficar negativo; o PDV avisa. (Padaria costuma vender antes de lançar a produção.)
- Troco só sai de pagamento em dinheiro.
- Cancelar venda: só quem tem esse acesso, com motivo, e só enquanto o caixa daquela venda estiver aberto.
- Datas e filtros usam o horário de Brasília.

### Regras do crediário (decisões provisórias)

- Exige cliente cadastrado, módulo ligado e o acesso "Crediário". Sem juros automáticos e sem limite por cliente: o PDV só
  avisa quanto ele já deve
- A venda conta inteira no **faturamento** do dia (`sales.total_cents`); a parte a prazo fica em `sales.credit_cents`. No
  **fluxo de caixa** entra só o que foi pago na hora, e cada parcela entra quando é recebida (até lá, é previsão)
- Cada parcela é uma conta a receber ligada à venda (`finance_entries.sale_id`) e só muda por `src/server/credit.ts`
- Parcela recebida em dinheiro soma no esperado da gaveta do caixa aberto e exige caixa aberto; não é venda nova
- Recebimento parcial divide a parcela em duas linhas com o mesmo número. Encerrar sem receber nada exige "Cancelar vendas"
- Cancelar a venda apaga as parcelas; se alguma já foi recebida, é preciso desfazer o recebimento antes
- Cliente com parcela em aberto não pode ser excluído
- Na NFC-e vai como meio de pagamento 05 (crediário), a prazo

### Regras da agenda (decisões provisórias)

- Agenda e Profissionais só aparecem no menu para **salão** e **barbearia** (`hasAgenda()` em `src/lib/config.ts`).
- Um profissional não pode ter dois agendamentos ativos (agendado, confirmado, atendido) que se sobreponham.
  Além da checagem na tela, o **banco barra** com uma restrição de exclusão (`appointments_no_overlap`, migração 0002),
  então duas pessoas marcando ao mesmo tempo não pegam o mesmo horário. Encostar (um termina 10:00, outro começa 10:00) pode.
- Fora do expediente só com a caixa **"Encaixe fora do expediente"** marcada.
- **Folgas e feriados** (`/agenda/folgas`, acesso `agenda`): bloqueio de um profissional ou de todos, por período, dia inteiro ou
  parte do dia. Feriados nacionais, Carnaval e Corpus Christi são só sugeridos: a agenda fica aberta até alguém fechar. Os da
  cidade são cadastrados à mão.
- Agendar em folga ou feriado exige **"Encaixar mesmo assim"**, separado do encaixe fora do expediente.
- Uma falta futura que volta para "agendado" em folga ou feriado também pede confirmação.
- Cadastrar folga com clientes já marcados mostra quem são e só grava na confirmação. Os agendamentos não mudam sozinhos.
- Cliente pode ser do cadastro ou só nome e telefone (quem liga para marcar nem sempre tem cadastro).
- Todos os profissionais fazem todos os serviços (ainda não há vínculo profissional x serviço).
- Cancelado é final; para remarcar, cria-se outro. Faltou pode voltar para agendado.
- Cobrar no PDV usa o **preço atual** do serviço, não o do dia do agendamento. Cancelar a venda solta o agendamento para cobrar de novo.
- Expediente em horário de Brasília (UTC-3).

### Regras do financeiro (decisões provisórias)

- Vendas do PDV não viram "contas a receber": já entram recebidas e o fluxo de caixa soma as duas fontes.
- Cartão de crédito conta no dia da venda (não modela prazo de repasse da maquininha).
- Sangria/suprimento não entram no fluxo (só mudam o dinheiro de lugar).
- Faturamento por item divide o desconto da venda proporcionalmente entre os itens.
- Faturamento por profissional usa `sales.professional_id`: vem do agendamento ao cobrar pela agenda ou é escolhido no PDV.
- Financeiro, Relatórios e valores vendidos dependem das permissões de cada funcionário (`users.permissions`).

### Regras de estoque e compras (decisões provisórias)

- Custo do produto = custo médio ponderado, atualizado na entrada da compra e na produção. Estornar a compra não volta o custo anterior.
- Estoque pode ficar negativo (venda e produção não são bloqueadas; a tela avisa).
- Estoque, compras, produção e custos dependem da permissão da pessoa; ficha técnica, estorno de produção e exclusão de cadastros têm acessos próprios.
- Em **Compras**, abra o pedido e informe a quantidade entregue de cada produto (zero para o que faltou). O valor
  desta entrega inclui frete e desconto proporcionais. A primeira entrada bloqueia edição do pedido. Para terminar,
  lance o saldo numa nova entrega ou escolha **Encerrar saldo sem receber**, que mantém o histórico e as contas já criadas.
  O valor original continua identificado como pedido. Estorne apenas se quiser desfazer todas as entregas.
- A migração 0011 marca como integrais as entradas antigas com data de recebimento. Teste em cópia antes de atualizar.
  Depois da primeira entrega parcial, não volte ao código antigo, que tratava toda compra aberta como sem entrada.
- Sem o módulo Financeiro, a entrada de mercadoria não gera conta a pagar.
- Compra com parcela já paga não pode ser estornada (desfaça a baixa no financeiro antes).

### Regras de equipe e nota fiscal (decisões provisórias)

- O administrador (dono da conta) acessa tudo. A empresa nunca fica sem um administrador ativo, e só um administrador cadastra outro.
- Quem tem o acesso **Equipe e funções** sem ser administrador só dá acessos que também tem, e não altera, restaura nem
  desbloqueia quem tem mais acesso do que ele.
- Enquanto a pessoa usa uma senha provisória, ela não ganha acesso que quem definiu essa senha não tem.
- Ninguém desativa nem muda o próprio acesso, nem altera a própria função (só o administrador).
- Editar uma função pode levar a mudança a quem está nela; quem está com acessos diferentes dos dela
  (ajustados um a um, ou de antes de uma mudança) aparece pelo nome na tela da função e só muda se for marcado.
  Excluir uma função não muda o acesso de ninguém: as pessoas ficam sem função.
- Quem era "Gerente" continua com todos os acessos, menos mexer em administradores, até alguém salvar outra escolha.
- Sem a permissão **Ver o faturamento**, a pessoa só abre as próprias vendas das últimas 24 horas e fecha o caixa "às cegas"
  (conta a gaveta sem ver o valor esperado; a diferença aparece para quem vê o faturamento).
- Quem cadastra produtos sem **Controlar o estoque** cria o produto zerado, sem informar quantidade.
- Usuário cadastrado antes das permissões por pessoa (`users.permissions` nulo) mantém o acesso que tinha, até alguém salvar outra escolha.
- **Ver o faturamento** só lê: emitir, reenviar ou pôr nota em contingência exige **Vender no PDV** ou **Lista de notas fiscais**,
  e a venda precisa estar ao alcance da pessoa. Cancelar nota exige **Cancelar notas fiscais**. Só o administrador liga o ambiente
  de produção e, com ela ligada, só ele muda a configuração fiscal e o certificado.
- Cancelar a venda não cancela a nota sozinho (a tela avisa).
- Número rejeitado pela SEFAZ não é reaproveitado (a próxima tentativa usa o número seguinte); a inutilização
  desses números ainda é manual.

## Estrutura

```
src/
  app/(auth)/        login, cadastro e ações de autenticação
  app/(setup)/       cadastro inicial e criação de senha no 1º acesso
  app/(app)/         área logada (painel, PDV, vendas, cadastros, estoque, financeiro, notas, equipe...)
  app/(print)/       cupom para impressão
  app/api/health/    healthcheck (Docker e monitoramento)
  components/        componentes de interface
  db/                schema do banco (Drizzle) e conexão
  lib/               regras puras: formatação BR, validações, segmentos, permissões, fiscal
  server/            consultas sempre filtradas por empresa; server/fiscal = envio das notas
  proxy.ts           redireciona quem não está logado
drizzle/             migrações SQL
tests/               testes de regra de negócio (Vitest)
e2e/                 testes de ponta a ponta (Playwright)
docs/                nota fiscal, hospedagem gratuita e operação
```

## Comissão por profissional

A migração 0015 adiciona taxa e valor por item sem preencher vendas anteriores.
Execute as migrações antes de iniciar a versão nova. No fechamento, o PDV registra
as taxas vigentes do profissional escolhido ou, na ausência dele, do agendamento.
Sem profissional ou com taxa zero, registra zero. Alterações posteriores não
recalculam vendas já registradas. Os produtos recebem a parte proporcional do
total líquido arredondada ao centavo. O restante vai para os serviços. Por tipo,
a comissão é arredondada sobre a base acumulada e distribuída na ordem dos itens.

No relatório por profissional e no CSV, a comissão comprovada soma os valores
gravados. Vendas legadas aparecem em linha separada com estimativa pela taxa
atual. Não use a estimativa como comprovante. A exportação ganhou duas colunas
de comissão e uma de origem. Ajuste importadores que usavam a antiga coluna única.

Vendas canceladas deixam de compor o período original. Um caixa pode atravessar a
meia-noite. Cancelar depois pode alterar um relatório anterior, sem gerar um
lançamento de estorno no período do cancelamento. Os itens mantêm o registro
original. Esta versão não faz liquidação ou ajustes compensatórios de comissão.

## Próximos passos sugeridos

1. Homologar a nota fiscal com um CNPJ e certificado A1 reais (roteiro em `docs/nota-fiscal.md`), depois
   contingência offline e inutilização de números
2. Cobrança da assinatura dos clientes do SaaS (planos, período de teste e bloqueio por inadimplência)
