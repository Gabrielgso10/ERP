import {
  type AnyPgColumn,
  boolean,
  check,
  customType,
  date,
  index,
  integer,
  jsonb,
  smallint,
  numeric,
  pgEnum,
  pgTable,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from "drizzle-orm/pg-core";
import { sql } from "drizzle-orm";

/**
 * Multi-empresa (multi-tenant): toda tabela de negócio tem `companyId`.
 * Nunca consulte essas tabelas sem filtrar pela empresa da sessão
 * (use os helpers em src/server/*).
 */

export const segmentEnum = pgEnum("segment", [
  "padaria",
  "salao",
  "barbearia",
  "comercio",
  "outro",
]);

export const roleEnum = pgEnum("role", ["owner", "admin", "staff"]);

const timestamps = {
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true })
    .notNull()
    .defaultNow()
    .$onUpdate(() => new Date()),
};

export const companies = pgTable("companies", {
  id: uuid("id").primaryKey().defaultRandom(),
  name: text("name").notNull(),
  tradeName: text("trade_name"),
  cnpj: text("cnpj"),
  segment: segmentEnum("segment").notNull().default("outro"),
  /**
   * Módulos ligados (ver src/lib/segments.ts). Nulo = padrão do segmento.
   * Ex.: padaria vem sem agenda; salão e barbearia vêm com agenda e profissionais.
   */
  modules: text("modules").array(),
  idleStockDays: integer("idle_stock_days").notNull().default(90),
  /** Quando o dono terminou o cadastro inicial (/configurar). Nulo = ainda não configurou. */
  onboardedAt: timestamp("onboarded_at", { withTimezone: true }),
  /** Nomes que a empresa trocou nas telas (ex.: "Cabeleireira" no lugar de "Profissional"). Ver src/lib/segments.ts. */
  terms: jsonb("terms").$type<Record<string, string>>(),
  /** Tema de cores das telas. Ver src/lib/themes.ts. */
  theme: text("theme").notNull().default("pinho"),
  /** Muda a cada envio de logo (vai no endereço da imagem, para o navegador não usar a antiga). Nulo = sem logo. */
  logoVersion: text("logo_version"),
  ...timestamps,
});

const bytea = customType<{ data: Buffer }>({ dataType: () => "bytea" });

/** Imagem da logo, fora de `companies` para não vir junto em toda leitura da empresa. Entra no backup do banco. */
export const companyLogos = pgTable("company_logos", {
  companyId: uuid("company_id")
    .primaryKey()
    .references(() => companies.id, { onDelete: "cascade" }),
  mime: text("mime").notNull(),
  data: bytea("data").notNull(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});

/** Funções que a própria empresa cadastra (ex.: "Balconista"), com os acessos que preenchem o cadastro da pessoa. */
export const jobFunctions = pgTable(
  "job_functions",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    companyId: uuid("company_id")
      .notNull()
      .references(() => companies.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    permissions: text("permissions").array().notNull(),
    ...timestamps,
  },
  (t) => [uniqueIndex("job_functions_name_uq").on(t.companyId, sql`lower(${t.name})`)],
);

export const users = pgTable(
  "users",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    companyId: uuid("company_id")
      .notNull()
      .references(() => companies.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    email: text("email").notNull(),
    passwordHash: text("password_hash").notNull(),
    role: roleEnum("role").notNull().default("staff"),
    /**
     * O que o funcionário pode fazer (ver src/lib/permissions.ts). Só vale para role = staff.
     * Nulo = cadastrado antes das permissões por pessoa: mantém o acesso que já tinha.
     */
    permissions: text("permissions").array(),
    /** Função da pessoa. Só dá nome e preenche: quem vale é `permissions`, que pode ter sido ajustada. */
    functionId: uuid("function_id").references(() => jobFunctions.id, { onDelete: "set null" }),
    active: boolean("active").notNull().default(true),
    /**
     * Versão da sessão: sobe quando a senha muda, o papel muda ou o usuário é desativado.
     * Cookies emitidos com versão antiga deixam de valer na hora (logout em todos os aparelhos).
     */
    sessionVersion: integer("session_version").notNull().default(0),
    /** Precisa trocar a senha no próximo acesso (senha provisória criada pelo dono). */
    mustChangePassword: boolean("must_change_password").notNull().default(false),
    lastLoginAt: timestamp("last_login_at", { withTimezone: true }),
    /** SHA-256 do código de recuperação do dono (uso único). O código em si só aparece quando é gerado. */
    recoveryCodeHash: text("recovery_code_hash"),
    ...timestamps,
  },
  (t) => [uniqueIndex("users_email_uq").on(t.email), index("users_company_idx").on(t.companyId)],
);

/** Quem restaurou senha ou desbloqueou quem, e quando (ver src/server/access-events.ts). */
export const accessEvents = pgTable(
  "access_events",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    companyId: uuid("company_id")
      .notNull()
      .references(() => companies.id, { onDelete: "cascade" }),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    /** Quem fez. Nulo = pelo servidor (scripts/restaurar-senha.mjs). */
    actorId: uuid("actor_id").references(() => users.id, { onDelete: "set null" }),
    event: text("event").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("access_events_user_idx").on(t.companyId, t.userId, t.createdAt)],
);

/**
 * Tentativas de login (para bloquear força bruta). A chave é o e-mail e, separadamente, o IP.
 * Linhas antigas são apagadas sozinhas no próximo login (ver src/server/rate-limit.ts).
 */
export const loginAttempts = pgTable(
  "login_attempts",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    key: text("key").notNull(),
    success: boolean("success").notNull().default(false),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("login_attempts_key_idx").on(t.key, t.createdAt)],
);

export const customers = pgTable(
  "customers",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    companyId: uuid("company_id")
      .notNull()
      .references(() => companies.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    document: text("document"), // CPF ou CNPJ, só dígitos
    phone: text("phone"),
    email: text("email"),
    birthDate: date("birth_date"),
    zipCode: text("zip_code"),
    street: text("street"),
    number: text("number"),
    district: text("district"),
    city: text("city"),
    state: text("state"),
    notes: text("notes"),
    active: boolean("active").notNull().default(true),
    ...timestamps,
  },
  (t) => [index("customers_company_idx").on(t.companyId, t.name)],
);

export const products = pgTable(
  "products",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    companyId: uuid("company_id")
      .notNull()
      .references(() => companies.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    sku: text("sku"),
    barcode: text("barcode"), // GTIN/EAN
    unit: text("unit").notNull().default("UN"), // UN, KG, L, CX...
    priceCents: integer("price_cents").notNull().default(0),
    costCents: integer("cost_cents").notNull().default(0),
    stockQty: numeric("stock_qty", { precision: 14, scale: 3 }).notNull().default("0"),
    minStock: numeric("min_stock", { precision: 14, scale: 3 }).notNull().default("0"),
    ncm: text("ncm"), // necessário para NF-e/NFC-e
    /** CFOP e CSOSN próprios do produto (nulo = padrão da empresa em Configurações > Nota fiscal). */
    cfop: text("cfop"),
    csosn: text("csosn"),
    /** Aparece no PDV. Insumos (farinha, ovos...) ficam desmarcados: só entram em compras e receitas. */
    sellable: boolean("sellable").notNull().default(true),
    /** Ficha técnica: quanto uma receita rende, na unidade do produto (ex.: 2,5 KG de pão). Nulo = sem receita. */
    recipeYield: numeric("recipe_yield", { precision: 14, scale: 3 }),
    /** Categoria (nome livre, sugerido pela tabela `categories`): Pães, Bolos, Bebidas... */
    category: text("category"),
    active: boolean("active").notNull().default(true),
    ...timestamps,
  },
  (t) => [
    index("products_company_idx").on(t.companyId, t.name),
    uniqueIndex("products_company_sku_uq").on(t.companyId, t.sku),
  ],
);

export const services = pgTable(
  "services",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    companyId: uuid("company_id")
      .notNull()
      .references(() => companies.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    priceCents: integer("price_cents").notNull().default(0),
    durationMin: integer("duration_min").notNull().default(30),
    serviceCode: text("service_code"), // item da lista de serviços (NFS-e)
    /** Categoria (nome livre, sugerido pela tabela `categories`): Cabelo, Barba, Unhas... */
    category: text("category"),
    active: boolean("active").notNull().default(true),
    ...timestamps,
  },
  (t) => [index("services_company_idx").on(t.companyId, t.name)],
);

/**
 * Categorias por empresa, criadas no cadastro inicial conforme o segmento e editáveis
 * em Configurações. Produtos, serviços e contas guardam o nome (texto), então apagar
 * uma categoria daqui não mexe nos cadastros antigos; ela só deixa de ser sugerida.
 */
export const categoryKindEnum = pgEnum("category_kind", ["produto", "servico", "pagar", "receber"]);

export const categories = pgTable(
  "categories",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    companyId: uuid("company_id")
      .notNull()
      .references(() => companies.id, { onDelete: "cascade" }),
    kind: categoryKindEnum("kind").notNull(),
    name: text("name").notNull(),
    position: smallint("position").notNull().default(0),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [uniqueIndex("categories_company_kind_name_uq").on(t.companyId, t.kind, sql`lower(${t.name})`)],
);

/* ------------------------------------------------------------------ */
/* Vendas / PDV                                                        */
/* ------------------------------------------------------------------ */

export const cashStatusEnum = pgEnum("cash_status", ["open", "closed"]);
export const cashMovementTypeEnum = pgEnum("cash_movement_type", ["suprimento", "sangria"]);
export const saleStatusEnum = pgEnum("sale_status", ["completed", "canceled"]);
export const saleItemKindEnum = pgEnum("sale_item_kind", ["product", "service"]);
export const paymentMethodEnum = pgEnum("payment_method", [
  "dinheiro",
  "pix",
  "cartao_debito",
  "cartao_credito",
  "outro",
  // Crediário da loja: parte da venda que fica para receber em parcelas (finance_entries.sale_id).
  "crediario",
]);
/**
 * Motivo de cada movimentação de estoque. "ajuste", "perda" e "uso_interno" são os ajustes
 * manuais (sempre com observação); "inventario" é a diferença da contagem física.
 */
export const stockReasonEnum = pgEnum("stock_reason", [
  "venda",
  "cancelamento_venda",
  "ajuste",
  "estoque_inicial",
  "compra",
  "cancelamento_compra",
  "inventario",
  "perda",
  "uso_interno",
  "producao",
  "cancelamento_producao",
]);

/** Caixa: uma sessão de abertura/fechamento. Só pode haver um caixa aberto por empresa. */
export const cashRegisters = pgTable(
  "cash_registers",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    companyId: uuid("company_id")
      .notNull()
      .references(() => companies.id, { onDelete: "cascade" }),
    status: cashStatusEnum("status").notNull().default("open"),
    openedBy: uuid("opened_by").references(() => users.id, { onDelete: "set null" }),
    openedAt: timestamp("opened_at", { withTimezone: true }).notNull().defaultNow(),
    openingCents: integer("opening_cents").notNull().default(0),
    closedBy: uuid("closed_by").references(() => users.id, { onDelete: "set null" }),
    closedAt: timestamp("closed_at", { withTimezone: true }),
    /** Dinheiro que deveria estar na gaveta no fechamento (calculado). */
    expectedCashCents: integer("expected_cash_cents"),
    /** Dinheiro contado na gaveta no fechamento (informado). */
    countedCashCents: integer("counted_cash_cents"),
    notes: text("notes"),
    ...timestamps,
  },
  (t) => [
    index("cash_registers_company_idx").on(t.companyId, t.openedAt),
    uniqueIndex("cash_registers_one_open_uq").on(t.companyId).where(sql`status = 'open'`),
  ],
);

/** Suprimento (entrada de troco) e sangria (retirada) de dinheiro do caixa. */
export const cashMovements = pgTable(
  "cash_movements",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    companyId: uuid("company_id")
      .notNull()
      .references(() => companies.id, { onDelete: "cascade" }),
    cashRegisterId: uuid("cash_register_id")
      .notNull()
      .references(() => cashRegisters.id, { onDelete: "cascade" }),
    type: cashMovementTypeEnum("type").notNull(),
    amountCents: integer("amount_cents").notNull(),
    notes: text("notes"),
    userId: uuid("user_id").references(() => users.id, { onDelete: "set null" }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    /** Movimento desfeito: continua no histórico, mas não entra no esperado da gaveta. */
    canceledAt: timestamp("canceled_at", { withTimezone: true }),
    canceledBy: uuid("canceled_by").references(() => users.id, { onDelete: "set null" }),
  },
  (t) => [index("cash_movements_register_idx").on(t.cashRegisterId)],
);

export const sales = pgTable(
  "sales",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    companyId: uuid("company_id")
      .notNull()
      .references(() => companies.id, { onDelete: "cascade" }),
    /** Número sequencial da venda dentro da empresa (1, 2, 3...). */
    number: integer("number").notNull(),
    cashRegisterId: uuid("cash_register_id")
      .notNull()
      .references(() => cashRegisters.id, { onDelete: "restrict" }),
    customerId: uuid("customer_id").references(() => customers.id, { onDelete: "set null" }),
    userId: uuid("user_id").references(() => users.id, { onDelete: "set null" }),
    /**
     * Profissional que atendeu (salão/barbearia). Preenchido sozinho quando a venda vem
     * de um agendamento, ou escolhido no PDV. Base do relatório de faturamento por profissional.
     */
    professionalId: uuid("professional_id").references((): AnyPgColumn => professionals.id, { onDelete: "set null" }),
    status: saleStatusEnum("status").notNull().default("completed"),
    subtotalCents: integer("subtotal_cents").notNull(),
    discountCents: integer("discount_cents").notNull().default(0),
    totalCents: integer("total_cents").notNull(),
    /** Troco devolvido em dinheiro. */
    changeCents: integer("change_cents").notNull().default(0),
    /** Parte do total que ficou no crediário: conta no faturamento, mas só vira dinheiro ao receber cada parcela. */
    creditCents: integer("credit_cents").notNull().default(0),
    notes: text("notes"),
    canceledAt: timestamp("canceled_at", { withTimezone: true }),
    canceledBy: uuid("canceled_by").references(() => users.id, { onDelete: "set null" }),
    cancelReason: text("cancel_reason"),
    /**
     * Chave que o PDV gera para cada tentativa de finalizar. Se a conexão cai depois de gravar e o caixa
     * tenta de novo, a mesma chave devolve a venda que já existe, em vez de gravar outra.
     */
    requestId: uuid("request_id"),
    /** Resumo (sha-256) do pedido daquela chave: a mesma chave com outro conteúdo é recusada, não devolvida. */
    requestHash: text("request_hash"),
    ...timestamps,
  },
  (t) => [
    uniqueIndex("sales_company_number_uq").on(t.companyId, t.number),
    uniqueIndex("sales_company_request_uq").on(t.companyId, t.requestId).where(sql`request_id is not null`),
    index("sales_company_created_idx").on(t.companyId, t.createdAt),
    index("sales_register_idx").on(t.cashRegisterId),
    index("sales_professional_idx").on(t.companyId, t.professionalId),
    index("sales_customer_idx").on(t.customerId, t.createdAt).where(sql`customer_id is not null`),
  ],
);

/**
 * Tentativa do PDV descartada ao ser conferida sem resposta: a chave fica reservada para que, se o pedido
 * original ainda chegar ao servidor depois, ele seja recusado em vez de gravar uma venda que o caixa acha
 * que não existe.
 */
export const discardedSaleRequests = pgTable(
  "discarded_sale_requests",
  {
    companyId: uuid("company_id")
      .notNull()
      .references(() => companies.id, { onDelete: "cascade" }),
    requestId: uuid("request_id").notNull(),
    userId: uuid("user_id").references(() => users.id, { onDelete: "set null" }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [uniqueIndex("discarded_sale_requests_uq").on(t.companyId, t.requestId)],
);

export const saleItems = pgTable(
  "sale_items",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    companyId: uuid("company_id")
      .notNull()
      .references(() => companies.id, { onDelete: "cascade" }),
    saleId: uuid("sale_id")
      .notNull()
      .references(() => sales.id, { onDelete: "cascade" }),
    kind: saleItemKindEnum("kind").notNull(),
    productId: uuid("product_id").references(() => products.id, { onDelete: "set null" }),
    serviceId: uuid("service_id").references(() => services.id, { onDelete: "set null" }),
    /** Nome e unidade copiados no momento da venda (o cadastro pode mudar depois). */
    description: text("description").notNull(),
    unit: text("unit").notNull().default("UN"),
    quantity: numeric("quantity", { precision: 14, scale: 3 }).notNull(),
    unitPriceCents: integer("unit_price_cents").notNull(),
    // NULL em ambas as colunas identifica vendas anteriores ao congelamento.
    commissionBps: integer("commission_bps"),
    commissionCents: integer("commission_cents"),
    totalCents: integer("total_cents").notNull(),
  },
  (t) => [
    index("sale_items_sale_idx").on(t.saleId),
    check("sale_items_commission_pair", sql`
      (${t.commissionBps} is null and ${t.commissionCents} is null) or
      (${t.commissionBps} is not null and ${t.commissionCents} is not null
       and ${t.commissionBps} between 0 and 10000 and ${t.commissionCents} >= 0)`),
  ],
);

export const salePayments = pgTable(
  "sale_payments",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    companyId: uuid("company_id")
      .notNull()
      .references(() => companies.id, { onDelete: "cascade" }),
    saleId: uuid("sale_id")
      .notNull()
      .references(() => sales.id, { onDelete: "cascade" }),
    method: paymentMethodEnum("method").notNull(),
    /** Valor recebido nesta forma (em dinheiro pode ser maior que o total; a diferença é o troco). */
    amountCents: integer("amount_cents").notNull(),
  },
  (t) => [index("sale_payments_sale_idx").on(t.saleId)],
);

/** Histórico de entradas e saídas de estoque (auditoria). */
export const stockMovements = pgTable(
  "stock_movements",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    companyId: uuid("company_id")
      .notNull()
      .references(() => companies.id, { onDelete: "cascade" }),
    productId: uuid("product_id")
      .notNull()
      .references(() => products.id, { onDelete: "cascade" }),
    /** Positivo = entrada, negativo = saída. */
    quantity: numeric("quantity", { precision: 14, scale: 3 }).notNull(),
    reason: stockReasonEnum("reason").notNull(),
    /** Saldo do produto logo depois desta movimentação. */
    balanceAfter: numeric("balance_after", { precision: 14, scale: 3 }),
    /** Custo unitário da entrada (compra/produção) ou o custo médio na hora da saída. */
    unitCostCents: integer("unit_cost_cents"),
    notes: text("notes"),
    saleId: uuid("sale_id").references(() => sales.id, { onDelete: "set null" }),
    purchaseId: uuid("purchase_id").references((): AnyPgColumn => purchases.id, { onDelete: "set null" }),
    productionId: uuid("production_id").references((): AnyPgColumn => productions.id, { onDelete: "set null" }),
    userId: uuid("user_id").references(() => users.id, { onDelete: "set null" }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    index("stock_movements_product_idx").on(t.companyId, t.productId, t.createdAt),
    index("stock_movements_company_idx").on(t.companyId, t.createdAt),
    // Parciais: só as linhas que têm a origem ocupam espaço.
    index("stock_movements_sale_idx").on(t.saleId).where(sql`sale_id is not null`),
    index("stock_movements_purchase_idx").on(t.purchaseId).where(sql`purchase_id is not null`),
    index("stock_movements_production_idx").on(t.productionId).where(sql`production_id is not null`),
  ],
);

/* ------------------------------------------------------------------ */
/* Agenda (salão / barbearia)                                          */
/* ------------------------------------------------------------------ */

export const appointmentStatusEnum = pgEnum("appointment_status", [
  "agendado",
  "confirmado",
  "atendido",
  "faltou",
  "cancelado",
]);

/** Profissional que atende (cabeleireira, barbeiro, manicure...). Pode ou não ter login. */
export const professionals = pgTable(
  "professionals",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    companyId: uuid("company_id")
      .notNull()
      .references(() => companies.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    phone: text("phone"),
    /** Cor dos blocos na agenda (#rrggbb). */
    color: text("color").notNull().default("#10b981"),
    /** Comissão sobre serviços, em centésimos de ponto percentual (40% = 4000). */
    commissionBps: integer("commission_bps").notNull().default(0),
    /** Comissão sobre produtos vendidos pelo profissional (pomada, shampoo...), mesma escala. */
    productCommissionBps: integer("product_commission_bps").notNull().default(0),
    userId: uuid("user_id").references(() => users.id, { onDelete: "set null" }),
    active: boolean("active").notNull().default(true),
    ...timestamps,
  },
  (t) => [index("professionals_company_idx").on(t.companyId, t.name)],
);

/**
 * Expediente semanal: um ou mais intervalos por dia da semana (ex.: 09:00-12:00 e 13:00-19:00).
 * Minutos desde a meia-noite no horário de Brasília.
 */
export const professionalHours = pgTable(
  "professional_hours",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    companyId: uuid("company_id")
      .notNull()
      .references(() => companies.id, { onDelete: "cascade" }),
    professionalId: uuid("professional_id")
      .notNull()
      .references(() => professionals.id, { onDelete: "cascade" }),
    /** 0 = domingo ... 6 = sábado */
    weekday: smallint("weekday").notNull(),
    startMin: smallint("start_min").notNull(),
    endMin: smallint("end_min").notNull(),
  },
  (t) => [index("professional_hours_prof_idx").on(t.professionalId, t.weekday)],
);

export const scheduleBlockKindEnum = pgEnum("schedule_block_kind", ["folga", "ferias", "feriado", "outro"]);

/**
 * Folga, férias, feriado ou outro período sem atendimento. Sem profissional = todos (estabelecimento fechado).
 * Datas no horário de Brasília, com o último dia incluído. Sem horário = dia inteiro; com horário, o mesmo
 * trecho se repete em cada dia do período.
 */
export const scheduleBlocks = pgTable(
  "schedule_blocks",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    companyId: uuid("company_id")
      .notNull()
      .references(() => companies.id, { onDelete: "cascade" }),
    professionalId: uuid("professional_id").references(() => professionals.id, { onDelete: "cascade" }),
    kind: scheduleBlockKindEnum("kind").notNull(),
    description: text("description"),
    startDate: date("start_date").notNull(),
    endDate: date("end_date").notNull(),
    startMin: integer("start_min"),
    endMin: integer("end_min"),
    createdBy: uuid("created_by").references(() => users.id, { onDelete: "set null" }),
    ...timestamps,
  },
  (t) => [
    index("schedule_blocks_company_idx").on(t.companyId, t.endDate),
    index("schedule_blocks_professional_idx").on(t.professionalId),
    check("schedule_blocks_period", sql`${t.endDate} >= ${t.startDate}`),
    check(
      "schedule_blocks_hours",
      sql`(${t.startMin} is null and ${t.endMin} is null) or (${t.startMin} is not null and ${t.endMin} is not null and ${t.startMin} >= 0 and ${t.endMin} > ${t.startMin} and ${t.endMin} <= 1440)`,
    ),
  ],
);

/**
 * Agendamento. Horário duplicado é barrado no banco por uma restrição de exclusão
 * (ver migração 0002): o mesmo profissional não pode ter dois agendamentos ativos
 * (agendado, confirmado, atendido) que se sobreponham.
 */
export const appointments = pgTable(
  "appointments",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    companyId: uuid("company_id")
      .notNull()
      .references(() => companies.id, { onDelete: "cascade" }),
    professionalId: uuid("professional_id")
      .notNull()
      .references(() => professionals.id, { onDelete: "restrict" }),
    customerId: uuid("customer_id").references(() => customers.id, { onDelete: "set null" }),
    /** Nome do cliente (copiado do cadastro ou digitado para quem não tem cadastro). */
    customerName: text("customer_name").notNull(),
    customerPhone: text("customer_phone"),
    startsAt: timestamp("starts_at", { withTimezone: true }).notNull(),
    endsAt: timestamp("ends_at", { withTimezone: true }).notNull(),
    status: appointmentStatusEnum("status").notNull().default("agendado"),
    /** Soma dos preços dos serviços no momento do agendamento (estimativa; o PDV cobra o preço atual). */
    totalCents: integer("total_cents").notNull().default(0),
    notes: text("notes"),
    /** Venda gerada no PDV ao cobrar o atendimento. */
    saleId: uuid("sale_id").references(() => sales.id, { onDelete: "set null" }),
    createdBy: uuid("created_by").references(() => users.id, { onDelete: "set null" }),
    canceledAt: timestamp("canceled_at", { withTimezone: true }),
    ...timestamps,
  },
  (t) => [
    index("appointments_company_starts_idx").on(t.companyId, t.startsAt),
    index("appointments_professional_idx").on(t.professionalId, t.startsAt),
    index("appointments_customer_idx").on(t.customerId),
    uniqueIndex("appointments_sale_uq").on(t.saleId),
  ],
);

export const appointmentServices = pgTable(
  "appointment_services",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    companyId: uuid("company_id")
      .notNull()
      .references(() => companies.id, { onDelete: "cascade" }),
    appointmentId: uuid("appointment_id")
      .notNull()
      .references(() => appointments.id, { onDelete: "cascade" }),
    serviceId: uuid("service_id").references(() => services.id, { onDelete: "set null" }),
    description: text("description").notNull(),
    durationMin: integer("duration_min").notNull(),
    priceCents: integer("price_cents").notNull(),
    position: smallint("position").notNull().default(0),
  },
  (t) => [index("appointment_services_appt_idx").on(t.appointmentId)],
);

/* ------------------------------------------------------------------ */
/* Financeiro: contas a pagar e a receber                              */
/* ------------------------------------------------------------------ */

export const financeTypeEnum = pgEnum("finance_type", ["pagar", "receber"]);

/**
 * Conta a pagar (aluguel, fornecedor, luz...) ou a receber (fiado, pacote, serviço faturado).
 * Em aberto enquanto `paidDate` é nulo; "atrasada" é calculado (vencimento < hoje).
 * Parcelas/recorrências compartilham `groupId` e são numeradas em `installment`/`installments`.
 * As vendas do PDV NÃO entram aqui: já são recebidas no caixa e o fluxo de caixa soma as duas fontes.
 * A exceção é o crediário: cada parcela é uma conta a receber com `saleId`, e o fluxo tira `sales.credit_cents`
 * do valor da venda para não somar duas vezes. Essas contas só mudam por src/server/credit.ts.
 */
export const financeEntries = pgTable(
  "finance_entries",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    companyId: uuid("company_id")
      .notNull()
      .references(() => companies.id, { onDelete: "cascade" }),
    type: financeTypeEnum("type").notNull(),
    description: text("description").notNull(),
    category: text("category"),
    /** Fornecedor (a pagar) ou de quem receber, quando não é um cliente cadastrado. */
    counterparty: text("counterparty"),
    customerId: uuid("customer_id").references(() => customers.id, { onDelete: "set null" }),
    amountCents: integer("amount_cents").notNull(),
    dueDate: date("due_date").notNull(),
    /** Data do pagamento/recebimento. Nulo = em aberto. */
    paidDate: date("paid_date"),
    /** Valor efetivamente pago (pode ter juros ou desconto). */
    paidAmountCents: integer("paid_amount_cents"),
    paymentMethod: paymentMethodEnum("payment_method"),
    groupId: uuid("group_id"),
    /** Compra que gerou esta conta a pagar (entrada de mercadoria). */
    purchaseId: uuid("purchase_id").references((): AnyPgColumn => purchases.id, { onDelete: "set null" }),
    /** Venda do PDV no crediário que gerou esta parcela. */
    saleId: uuid("sale_id").references(() => sales.id, { onDelete: "cascade" }),
    /** Caixa que estava aberto ao receber a parcela: o dinheiro entra no esperado da gaveta dele. */
    cashRegisterId: uuid("cash_register_id").references(() => cashRegisters.id, { onDelete: "set null" }),
    /** Quem recebeu a parcela do crediário. */
    receivedBy: uuid("received_by").references(() => users.id, { onDelete: "set null" }),
    /** Sobe a cada recebimento ou estorno da parcela: a tela manda a que mostrou, e tela desatualizada é recusada. */
    revision: integer("revision").notNull().default(0),
    installment: smallint("installment").notNull().default(1),
    installments: smallint("installments").notNull().default(1),
    notes: text("notes"),
    createdBy: uuid("created_by").references(() => users.id, { onDelete: "set null" }),
    ...timestamps,
  },
  (t) => [
    index("finance_entries_due_idx").on(t.companyId, t.type, t.dueDate),
    index("finance_entries_paid_idx").on(t.companyId, t.paidDate),
    index("finance_entries_group_idx").on(t.groupId),
    index("finance_entries_sale_idx").on(t.saleId).where(sql`sale_id is not null`),
    index("finance_entries_register_idx").on(t.cashRegisterId).where(sql`cash_register_id is not null`),
  ],
);

/* ------------------------------------------------------------------ */
/* Compras: fornecedores, pedido de compra e entrada de mercadoria      */
/* ------------------------------------------------------------------ */

export const suppliers = pgTable(
  "suppliers",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    companyId: uuid("company_id")
      .notNull()
      .references(() => companies.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    document: text("document"), // CNPJ ou CPF, só dígitos/letras
    contactName: text("contact_name"),
    phone: text("phone"),
    email: text("email"),
    notes: text("notes"),
    active: boolean("active").notNull().default(true),
    ...timestamps,
  },
  (t) => [index("suppliers_company_idx").on(t.companyId, t.name)],
);

/**
 * Pedido de compra. "aberto" = pedido feito, mercadoria ainda não chegou (pode editar);
 * "recebido" = entrada feita: somou no estoque, atualizou o custo médio e gerou as contas a pagar;
 * "cancelado" = pedido desistido ou entrada estornada.
 */
export const purchaseStatusEnum = pgEnum("purchase_status", ["aberto", "recebido", "cancelado"]);

export const purchases = pgTable(
  "purchases",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    companyId: uuid("company_id")
      .notNull()
      .references(() => companies.id, { onDelete: "cascade" }),
    number: integer("number").notNull(),
    supplierId: uuid("supplier_id").references(() => suppliers.id, { onDelete: "set null" }),
    status: purchaseStatusEnum("status").notNull().default("aberto"),
    orderDate: date("order_date").notNull(),
    expectedDate: date("expected_date"),
    /** Número da nota fiscal do fornecedor (informado na entrada). */
    invoiceNumber: text("invoice_number"),
    /** Chave da NF-e do fornecedor quando a compra veio do XML (evita importar a mesma nota duas vezes). */
    nfeKey: text("nfe_key"),
    subtotalCents: integer("subtotal_cents").notNull().default(0),
    freightCents: integer("freight_cents").notNull().default(0),
    discountCents: integer("discount_cents").notNull().default(0),
    totalCents: integer("total_cents").notNull().default(0),
    notes: text("notes"),
    receivedDate: date("received_date"),
    balanceClosed: boolean("balance_closed").notNull().default(false),
    receipts: jsonb("receipts").$type<{
      date: string;
      userId: string;
      invoice: string | null;
      amountCents: number;
      lines: { itemId: string; quantity: string }[];
    }[]>().notNull().default([]),
    receivedBy: uuid("received_by").references(() => users.id, { onDelete: "set null" }),
    canceledAt: timestamp("canceled_at", { withTimezone: true }),
    cancelReason: text("cancel_reason"),
    createdBy: uuid("created_by").references(() => users.id, { onDelete: "set null" }),
    ...timestamps,
  },
  (t) => [
    uniqueIndex("purchases_company_number_uq").on(t.companyId, t.number),
    index("purchases_company_status_idx").on(t.companyId, t.status, t.orderDate),
    index("purchases_supplier_idx").on(t.supplierId),
    uniqueIndex("purchases_company_nfe_key_uq").on(t.companyId, t.nfeKey).where(sql`nfe_key is not null`),
  ],
);

export const purchaseItems = pgTable(
  "purchase_items",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    companyId: uuid("company_id")
      .notNull()
      .references(() => companies.id, { onDelete: "cascade" }),
    purchaseId: uuid("purchase_id")
      .notNull()
      .references(() => purchases.id, { onDelete: "cascade" }),
    productId: uuid("product_id").references(() => products.id, { onDelete: "set null" }),
    description: text("description").notNull(),
    unit: text("unit").notNull().default("UN"),
    quantity: numeric("quantity", { precision: 14, scale: 3 }).notNull(),
    receivedQty: numeric("received_qty", { precision: 14, scale: 3 }).notNull().default("0"),
    unitCostCents: integer("unit_cost_cents").notNull(),
    totalCents: integer("total_cents").notNull(),
    position: smallint("position").notNull().default(0),
  },
  (t) => [index("purchase_items_purchase_idx").on(t.purchaseId)],
);

/* ------------------------------------------------------------------ */
/* Produção (padaria): ficha técnica e ordens de produção               */
/* ------------------------------------------------------------------ */

/** Ficha técnica: insumos de uma receita do produto, na unidade do insumo, para render `products.recipeYield`. */
export const recipeItems = pgTable(
  "recipe_items",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    companyId: uuid("company_id")
      .notNull()
      .references(() => companies.id, { onDelete: "cascade" }),
    productId: uuid("product_id")
      .notNull()
      .references(() => products.id, { onDelete: "cascade" }),
    ingredientId: uuid("ingredient_id")
      .notNull()
      .references(() => products.id, { onDelete: "restrict" }),
    quantity: numeric("quantity", { precision: 14, scale: 3 }).notNull(),
    position: smallint("position").notNull().default(0),
  },
  (t) => [
    index("recipe_items_product_idx").on(t.productId),
    uniqueIndex("recipe_items_product_ingredient_uq").on(t.productId, t.ingredientId),
  ],
);

/** Produção: baixa os insumos da receita e dá entrada no produto acabado, com o custo apurado. */
export const productions = pgTable(
  "productions",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    companyId: uuid("company_id")
      .notNull()
      .references(() => companies.id, { onDelete: "cascade" }),
    number: integer("number").notNull(),
    productId: uuid("product_id")
      .notNull()
      .references(() => products.id, { onDelete: "restrict" }),
    /** Quantas receitas foram feitas (pode ser fração, ex.: meia receita). */
    batches: numeric("batches", { precision: 14, scale: 3 }).notNull(),
    /** Quantidade que entrou no estoque (rendimento × receitas, ou o que realmente saiu do forno). */
    quantity: numeric("quantity", { precision: 14, scale: 3 }).notNull(),
    /** Custo dos insumos consumidos (pelo custo médio de cada um na hora). */
    totalCostCents: integer("total_cost_cents").notNull(),
    unitCostCents: integer("unit_cost_cents").notNull(),
    notes: text("notes"),
    userId: uuid("user_id").references(() => users.id, { onDelete: "set null" }),
    canceledAt: timestamp("canceled_at", { withTimezone: true }),
    canceledBy: uuid("canceled_by").references(() => users.id, { onDelete: "set null" }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex("productions_company_number_uq").on(t.companyId, t.number),
    index("productions_company_created_idx").on(t.companyId, t.createdAt),
  ],
);

/* ------------------------------------------------------------------ */
/* Nota fiscal (emissor próprio: NFC-e na SEFAZ e NFS-e nacional)      */
/* ------------------------------------------------------------------ */

/** simulacao = monta e valida a nota sem enviar (para treinar e demonstrar, sem certificado). */
export const fiscalEnvironmentEnum = pgEnum("fiscal_environment", ["simulacao", "homologacao", "producao"]);
export const fiscalKindEnum = pgEnum("fiscal_kind", ["nfce", "nfse"]);
export const fiscalStatusEnum = pgEnum("fiscal_status", [
  "simulado",
  "processando",
  "autorizado",
  "rejeitado",
  "cancelado",
  "erro",
  /** NFC-e emitida em contingência off-line: vale para a venda, mas precisa ser transmitida depois. */
  "contingencia",
]);

/** Dados fiscais da empresa (um registro por empresa). Segredos ficam cifrados (AES-256-GCM). */
export const fiscalSettings = pgTable("fiscal_settings", {
  companyId: uuid("company_id")
    .primaryKey()
    .references(() => companies.id, { onDelete: "cascade" }),
  environment: fiscalEnvironmentEnum("environment").notNull().default("simulacao"),
  nfceEnabled: boolean("nfce_enabled").notNull().default(false),
  nfseEnabled: boolean("nfse_enabled").notNull().default(false),
  /** Emite sozinho ao finalizar a venda no PDV. */
  autoEmit: boolean("auto_emit").notNull().default(false),
  legalName: text("legal_name"),
  tradeName: text("trade_name"),
  cnpj: text("cnpj"),
  stateRegistration: text("state_registration"),
  municipalRegistration: text("municipal_registration"),
  /** CRT: 1 Simples Nacional, 2 SN excesso de sublimite, 4 MEI. (3 = regime normal, ainda não suportado.) */
  crt: smallint("crt").notNull().default(1),
  /** NFS-e nacional (opSimpNac): 1 não optante, 2 MEI, 3 ME/EPP. */
  simplesOption: smallint("simples_option").notNull().default(3),
  cityIbge: text("city_ibge"),
  street: text("street"),
  number: text("number"),
  complement: text("complement"),
  district: text("district"),
  city: text("city"),
  state: text("state"),
  zipCode: text("zip_code"),
  phone: text("phone"),
  nfceSeries: text("nfce_series").notNull().default("1"),
  dpsSeries: text("dps_series").notNull().default("1"),
  cscId: integer("csc_id"),
  cscEnc: text("csc_enc"),
  defaultCfop: text("default_cfop").notNull().default("5102"),
  defaultCsosn: text("default_csosn").notNull().default("102"),
  defaultNcm: text("default_ncm"),
  /** cTribNac padrão dos serviços (ex.: 060101 = cabeleireiros, barbeiros). Confirmar com o contador. */
  defaultServiceCode: text("default_service_code"),
  certEnc: text("cert_enc"),
  certPasswordEnc: text("cert_password_enc"),
  certSubject: text("cert_subject"),
  certValidTo: timestamp("cert_valid_to", { withTimezone: true }),
  updatedAt: timestamp("updated_at", { withTimezone: true })
    .notNull()
    .defaultNow()
    .$onUpdate(() => new Date()),
});

/** Numeração própria por empresa, tipo, série e ambiente (UPDATE ... RETURNING: nunca repete). */
export const fiscalSequences = pgTable(
  "fiscal_sequences",
  {
    companyId: uuid("company_id")
      .notNull()
      .references(() => companies.id, { onDelete: "cascade" }),
    kind: fiscalKindEnum("kind").notNull(),
    series: text("series").notNull(),
    environment: fiscalEnvironmentEnum("environment").notNull(),
    lastNumber: integer("last_number").notNull().default(0),
  },
  (t) => [uniqueIndex("fiscal_sequences_uq").on(t.companyId, t.kind, t.series, t.environment)],
);

/** Notas emitidas (ou tentadas). O XML autorizado precisa ser guardado por 5 anos. */
export const fiscalDocuments = pgTable(
  "fiscal_documents",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    companyId: uuid("company_id")
      .notNull()
      .references(() => companies.id, { onDelete: "cascade" }),
    saleId: uuid("sale_id")
      .notNull()
      .references(() => sales.id, { onDelete: "restrict" }),
    kind: fiscalKindEnum("kind").notNull(),
    environment: fiscalEnvironmentEnum("environment").notNull(),
    status: fiscalStatusEnum("status").notNull(),
    series: text("series").notNull(),
    number: integer("number").notNull(),
    totalCents: integer("total_cents").notNull(),
    accessKey: text("access_key"),
    protocol: text("protocol"),
    /** URL do QR Code da NFC-e (consulta pública). */
    qrCodeUrl: text("qr_code_url"),
    xml: text("xml"),
    /** Dados enviados ao emissor (para auditoria e para reenviar). */
    payload: jsonb("payload"),
    message: text("message"),
    /**
     * Envio sem resposta conclusiva: a nota pode ter sido autorizada. Fica na lista "a conferir" até alguém
     * confirmar a situação na SEFAZ; o número dela nunca é reaproveitado em contingência.
     */
    needsCheck: boolean("needs_check").notNull().default(false),
    /** Reserva de envio: enquanto no futuro, outra tela não transmite a mesma nota. */
    sendingUntil: timestamp("sending_until", { withTimezone: true }),
    /** Tentativa de cancelamento fiscal. Sem protocolo, exige conciliação antes de outro envio. */
    cancelEvent: jsonb("cancel_event"),
    /** Conferências manuais e recusas registradas: quem, quando, resultado, protocolo e justificativa. */
    checkLog: jsonb("check_log").$type<Record<string, unknown>[]>().notNull().default([]),
    userId: uuid("user_id").references(() => users.id, { onDelete: "set null" }),
    canceledAt: timestamp("canceled_at", { withTimezone: true }),
    cancelReason: text("cancel_reason"),
    ...timestamps,
  },
  (t) => [
    index("fiscal_documents_company_idx").on(t.companyId, t.createdAt),
    index("fiscal_documents_sale_idx").on(t.saleId),
    // Uma nota válida por venda e tipo (rejeitadas, canceladas e com erro podem ser refeitas).
    // Escrito como "not in" para não citar o valor novo do enum na mesma migração que o cria.
    uniqueIndex("fiscal_documents_one_active_uq")
      .on(t.saleId, t.kind)
      .where(sql`status not in ('rejeitado', 'cancelado', 'erro')`),
  ],
);

export type Company = typeof companies.$inferSelect;
export type User = typeof users.$inferSelect;
export type Customer = typeof customers.$inferSelect;
export type Product = typeof products.$inferSelect;
export type Service = typeof services.$inferSelect;
export type CashRegister = typeof cashRegisters.$inferSelect;
export type Sale = typeof sales.$inferSelect;
export type SaleItem = typeof saleItems.$inferSelect;
export type SalePayment = typeof salePayments.$inferSelect;
export type PaymentMethod = (typeof paymentMethodEnum.enumValues)[number];
export type Professional = typeof professionals.$inferSelect;
export type ProfessionalHour = typeof professionalHours.$inferSelect;
export type Appointment = typeof appointments.$inferSelect;
export type AppointmentService = typeof appointmentServices.$inferSelect;
export type Category = typeof categories.$inferSelect;
export type CategoryKind = (typeof categoryKindEnum.enumValues)[number];
export type FinanceEntry = typeof financeEntries.$inferSelect;
export type FinanceType = (typeof financeTypeEnum.enumValues)[number];
export type Supplier = typeof suppliers.$inferSelect;
export type Purchase = typeof purchases.$inferSelect;
export type PurchaseItem = typeof purchaseItems.$inferSelect;
export type PurchaseStatus = (typeof purchaseStatusEnum.enumValues)[number];
export type StockReason = (typeof stockReasonEnum.enumValues)[number];
export type Production = typeof productions.$inferSelect;
export type AppointmentStatus = (typeof appointmentStatusEnum.enumValues)[number];
export type FiscalSettings = typeof fiscalSettings.$inferSelect;
export type FiscalDocument = typeof fiscalDocuments.$inferSelect;
export type FiscalEnvironment = (typeof fiscalEnvironmentEnum.enumValues)[number];
export type FiscalStatus = (typeof fiscalStatusEnum.enumValues)[number];
export type FiscalKind = (typeof fiscalKindEnum.enumValues)[number];
export type Role = (typeof roleEnum.enumValues)[number];
