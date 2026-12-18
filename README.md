# ERP para pequenos negócios

Sistema de gestão (SaaS multi-empresa) para padarias, salões de beleza, barbearias e pequenos comércios.
Nome provisório do produto: **Gestão Fácil** (troque em `src/lib/config.ts`).

## O que já tem

- Cadastro de empresa + login (cada empresa só enxerga os próprios dados)
- **Cadastro inicial por tipo de negócio** (`/configurar`): padaria, salão, barbearia, loja ou outro. O segmento
  liga os módulos certos (agenda só para quem trabalha com hora marcada), cria categorias de produtos, serviços e
  contas e, se quiser, cadastros de exemplo (pães e salgados na padaria, corte e barba na barbearia...)
- **Configurações** (dono/admin): liga e desliga módulos (produtos, compras, produção, serviços, agenda, financeiro, relatórios),
  troca os nomes das telas ("Barbeiros", "Fregueses", "Cabeleireira"...) e gerencia as categorias.
  Tudo que muda por segmento está em `src/lib/segments.ts`
- **Histórico do cliente**: total gasto, ticket médio, última visita, o que mais leva, compras, atendimentos
  (com faltas e profissional preferido), contas em aberto e **aniversário** com idade e link de parabéns no
  WhatsApp; lista de aniversariantes em Clientes e no painel
- Cadastros de **clientes** (CPF/CNPJ validado, inclusive CNPJ alfanumérico), **produtos** (preço, custo, estoque, estoque mínimo, EAN, NCM) e **serviços** (preço, duração)
- Painel com contadores, vendas do dia e alerta de estoque baixo
- **PDV (ponto de venda)**: carrinho com produtos e serviços, leitor de código de barras (`3*789...` para quantidade),
  produtos por KG, cliente opcional, desconto, pagamento dividido (dinheiro, Pix, débito, crédito, outro) e troco
- **Baixa de estoque** automática na venda, com histórico em `stock_movements`; cancelar a venda devolve o estoque
- **Caixa**: abertura com fundo de troco, sangria/suprimento, fechamento com dinheiro contado x esperado e relatório
- **Agenda (só salão e barbearia)**: profissionais com expediente semanal e intervalo de almoço, grade do dia por
  profissional, agendamento com um ou mais serviços (a duração vem do cadastro), sugestão de horários livres,
  status (agendado, confirmado, atendido, faltou, cancelado), link de confirmação por WhatsApp e
  **"Cobrar no PDV"**, que abre o PDV com cliente e serviços no carrinho e marca o agendamento como atendido
- **Vendas**: lista com filtro por data e por caixa, total e ticket médio, detalhe e cancelamento com motivo
- **Financeiro** (dono/admin): contas a pagar e a receber com categoria, fornecedor/cliente, parcelamento
  ou repetição mensal (conta fixa), baixa rápida ou com juros/desconto, desfazer baixa e **fluxo de caixa**
  diário (vendas + recebidos − pagos, com previsão do que está em aberto e despesas por categoria)
- **Relatórios de faturamento** (dono/admin): por dia, produto, serviço, profissional e forma de pagamento,
  com atalhos de período, comparação com o período anterior e **exportação CSV** (abre no Excel)
- **Compras e fornecedores** (dono/admin): cadastro de fornecedores, pedido de compra (com frete e desconto
  rateados no custo) e **entrada de mercadoria**, que soma no estoque, recalcula o **custo médio** e gera as
  **contas a pagar** (à vista ou parcelado a cada N dias, ex.: boleto 28/56). Estornar a compra tira do estoque
  e apaga as contas em aberto. "Comprar o que está acabando" monta o pedido com os produtos no estoque mínimo
- **Estoque** (dono/admin): posição com valor parado em estoque, filtros por categoria/insumo/estoque baixo,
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
| Testes | Vitest | Regras de negócio (dinheiro, CPF/CNPJ, validações) |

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
  com Caddy/Let's Encrypt e backup diário. Ver `docs/hospedagem-gratuita.md`.
  Vercel Hobby não serve: o plano grátis proíbe uso comercial.

## Rodando localmente

Pré-requisitos: Node 22+ e Docker (ou um Postgres próprio).

```bash
cp .env.example .env          # ajuste AUTH_SECRET
docker compose up -d          # sobe o Postgres
npm install
npm run db:migrate            # cria as tabelas
npm run dev                   # http://localhost:3000
```

Acesse `/cadastro` para criar a primeira empresa.

### Produção (servidor gratuito)

```bash
cp .env.producao.example .env      # senha do banco, AUTH_SECRET e DOMINIO
docker compose -f docker-compose.prod.yml up -d --build
```

Sobe Postgres, aplica as migrações, o app e o Caddy (HTTPS). Detalhes em `docs/hospedagem-gratuita.md`.

### Scripts

- `npm run dev` / `npm run build` / `npm start`
- `npm test` — testes (Vitest)
- `npm run typecheck` / `npm run lint`
- `npm run db:generate` — gera migração após mudar `src/db/schema.ts`
- `npm run db:migrate` — aplica migrações
- `npm run db:studio` — interface para ver o banco

### Regras de venda (decisões provisórias)

- Só vende com o caixa aberto, e só existe um caixa aberto por empresa.
- Os preços vêm sempre do cadastro no servidor; o navegador só manda itens e quantidades.
- A venda **não é bloqueada** se o estoque ficar negativo; o PDV avisa. (Padaria costuma vender antes de lançar a produção.)
- Troco só sai de pagamento em dinheiro.
- Cancelar venda: só dono/admin, com motivo, e só enquanto o caixa daquela venda estiver aberto.
- Datas e filtros usam o horário de Brasília.

### Regras da agenda (decisões provisórias)

- Agenda e Profissionais só aparecem no menu para **salão** e **barbearia** (`hasAgenda()` em `src/lib/config.ts`).
- Um profissional não pode ter dois agendamentos ativos (agendado, confirmado, atendido) que se sobreponham.
  Além da checagem na tela, o **banco barra** com uma restrição de exclusão (`appointments_no_overlap`, migração 0002),
  então duas pessoas marcando ao mesmo tempo não pegam o mesmo horário. Encostar (um termina 10:00, outro começa 10:00) pode.
- Fora do expediente só com a caixa **"Encaixe fora do expediente"** marcada.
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
- Funcionário (`staff`) não vê Financeiro nem Relatórios; no painel vê só os números do dia.

### Regras de estoque e compras (decisões provisórias)

- Custo do produto = custo médio ponderado, atualizado na entrada da compra e na produção. Estornar a compra não volta o custo anterior.
- Estoque pode ficar negativo (venda e produção não são bloqueadas; a tela avisa).
- Estoque, compras e fornecedores só para dono/admin; produção qualquer usuário registra, mas custos e estorno só dono/admin.
- Sem o módulo Financeiro, a entrada de mercadoria não gera conta a pagar.
- Compra com parcela já paga não pode ser estornada (desfaça a baixa no financeiro antes).

## Estrutura

```
src/
  app/(auth)/        login, cadastro e ações de autenticação
  app/(app)/         área logada: painel, clientes, produtos, serviços
  components/        componentes de interface
  db/                schema do banco (Drizzle) e conexão
  lib/               formatação BR, validações, config por segmento
  server/            consultas sempre filtradas por empresa
  proxy.ts           redireciona quem não está logado
drizzle/             migrações SQL
tests/               testes
```

## Próximos passos sugeridos

1. Recebimento parcial de pedido de compra e importação do XML da NF-e do fornecedor
2. Comissão por profissional (a base já existe no relatório por profissional)
3. Emissão de NFC-e / NF-e / NFS-e via API fiscal (ex.: Focus NFe)
4. Usuários da equipe e permissões por papel (`owner`, `admin`, `staff` já existem no banco)
