# ERP para pequenos negócios

Sistema de gestão (SaaS multi-empresa) para padarias, salões de beleza, barbearias e pequenos comércios.
Nome provisório do produto: **Gestão Fácil** (troque em `src/lib/config.ts`).

## O que já tem

- Cadastro de empresa + login (cada empresa só enxerga os próprios dados)
- Adaptação por tipo de negócio (menu e dicas mudam para padaria, salão, barbearia...)
- Cadastros de **clientes** (CPF/CNPJ validado, inclusive CNPJ alfanumérico), **produtos** (preço, custo, estoque, estoque mínimo, EAN, NCM) e **serviços** (preço, duração)
- Painel com contadores, vendas do dia e alerta de estoque baixo
- **PDV (ponto de venda)**: carrinho com produtos e serviços, leitor de código de barras (`3*789...` para quantidade),
  produtos por KG, cliente opcional, desconto, pagamento dividido (dinheiro, Pix, débito, crédito, outro) e troco
- **Baixa de estoque** automática na venda, com histórico em `stock_movements`; cancelar a venda devolve o estoque
- **Caixa**: abertura com fundo de troco, sangria/suprimento, fechamento com dinheiro contado x esperado e relatório
- **Vendas**: lista com filtro por data e por caixa, total e ticket médio, detalhe e cancelamento com motivo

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

1. Agenda para salão/barbearia
2. Financeiro (contas a receber/pagar)
3. Emissão de NFC-e / NF-e / NFS-e via API fiscal (ex.: Focus NFe)
4. Usuários da equipe e permissões por papel (`owner`, `admin`, `staff` já existem no banco)
