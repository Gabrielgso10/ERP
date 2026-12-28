/**
 * Matriz automatizada de permissões (issue #32). Para cada ação do servidor, página e rota do inventário:
 * 1. completude: tudo o que o código publica está declarado em tests/matriz/tabela.ts, e vice-versa;
 * 2. recusa: sem o acesso exigido (ou sem sessão, ou com senha provisória) nada muda no banco da empresa,
 *    comparando todas as linhas, e nada da empresa volta na resposta;
 * 3. controle positivo: com o acesso, a mesma chamada grava (prova de que a recusa não é um erro de dados);
 * 4. isolamento: com acesso total na empresa A, usar registros da empresa B não muda nem revela nada de B,
 *    nem grava em A referência a B.
 * Usa a autenticação de verdade (cookie assinado + leitura do banco); só os cookies e o redirecionamento do
 * Next são simulados. O envio fiscal é trocado por espiões: a recusa precisa acontecer antes de chegar nele.
 */
import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";

const jar = vi.hoisted(() => ({ token: undefined as string | undefined }));
const spies = vi.hoisted(() => ({ calls: 0 }));

vi.mock("server-only", () => ({}));
vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {}, unstable_noStore: () => {} }));
vi.mock("next/navigation", () => ({
  redirect: (to: string) => {
    throw Object.assign(new Error(`NEXT_REDIRECT ${to}`), { redirectTo: to });
  },
  permanentRedirect: (to: string) => {
    throw Object.assign(new Error(`NEXT_REDIRECT ${to}`), { redirectTo: to });
  },
  notFound: () => {
    throw Object.assign(new Error("NEXT_NOT_FOUND"), { notFound: true });
  },
}));
vi.mock("next/headers", () => ({
  cookies: async () => ({
    get: (n: string) => (n === "erp_session" && jar.token ? { name: n, value: jar.token } : undefined),
    getAll: () => (jar.token ? [{ name: "erp_session", value: jar.token }] : []),
    has: (n: string) => n === "erp_session" && Boolean(jar.token),
    set: () => {},
    delete: () => {},
  }),
  headers: async () => new Headers({ "user-agent": "matriz", "x-forwarded-for": "203.0.113.9" }),
}));
vi.mock("@/server/fiscal/emit", async (importOriginal) => {
  const real = await importOriginal<typeof import("@/server/fiscal/emit")>();
  const spy =
    (name: string) =>
    async () => {
      spies.calls++;
      return name === "transmitContingency" ? { sent: 0, failed: 0, total: 0 } : { id: "x", status: "simulado", message: "ok" };
    };
  return {
    ...real,
    emitForSale: spy("emitForSale"),
    transmitContingency: spy("transmitContingency"),
    retryUncertain: spy("retryUncertain"),
    contingencyWithNewNumber: spy("contingencyWithNewNumber"),
  };
});

const hasDb = Boolean(process.env.DATABASE_URL);

describe.skipIf(!hasDb)("matriz de permissões", async () => {
  const path = await import("node:path");
  const { db, schema } = await import("@/db");
  const { NextRequest } = await import("next/server");
  const { eq } = await import("drizzle-orm");
  const { signSession } = await import("@/lib/session");
  const { PERMISSIONS, normalizePermissions, can } = await import("@/lib/permissions");
  const { inventory } = await import("../matriz/inventario");
  const { ACOES, PAGINAS, ROTAS } = await import("../matriz/tabela");
  const { seedCompany, snapshot, dropCompany } = await import("../matriz/seed");
  type Seeded = Awaited<ReturnType<typeof seedCompany>>;
  type Regra = (typeof ACOES)[string]["regra"];
  type Permission = (typeof PERMISSIONS)[number]["key"];

  const ALL = PERMISSIONS.map((p) => p.key) as Permission[];
  const created: string[] = [];
  afterAll(async () => {
    for (const id of created) await dropCompany(id);
  });
  beforeEach(() => {
    jar.token = undefined;
    spies.calls = 0;
  });

  const inv = inventory();
  const root = path.resolve(__dirname, "../..");
  const load = (file: string) => import(/* @vite-ignore */ path.join(root, file));

  async function fresh(tag: string) {
    const s = await seedCompany(tag);
    created.push(s.companyId);
    return s;
  }

  /** Entra como `userId` com o papel e os acessos dados (gravados no banco, que é de onde a sessão lê). */
  async function signIn(userId: string, companyId: string, role: "owner" | "staff", permissions: string[] | null, mustChange = false) {
    const [u] = await db.update(schema.users).set({ role, permissions, mustChangePassword: mustChange }).where(eq(schema.users.id, userId)).returning();
    jar.token = await signSession({ userId, companyId, role, name: u.name, ver: u.sessionVersion });
  }

  /** Acessos sem o grupo: tira cada permissão do grupo e tudo o que depende dela. */
  function without(group: Permission | readonly Permission[]): Permission[] {
    const out = new Set(typeof group === "string" ? [group] : group);
    return normalizePermissions(ALL.filter((k) => !normalizePermissions([k]).some((p) => out.has(p))));
  }

  /** Executa e devolve o resultado, um redirecionamento ou um "não encontrado", sem deixar o erro subir. */
  async function run(fn: () => unknown): Promise<{ value?: unknown; redirect?: string; notFound?: boolean; error?: unknown }> {
    try {
      return { value: await fn() };
    } catch (err) {
      const e = err as { redirectTo?: string; notFound?: boolean };
      if (e?.redirectTo) return { redirect: e.redirectTo };
      if (e?.notFound) return { notFound: true };
      return { error: err };
    }
  }

  const isGuardRedirect = (r: { redirect?: string }) => r.redirect === "/painel" || r.redirect === "/login" || r.redirect === "/trocar-senha";

  /** Casos de recusa de uma regra: quem não pode, para cada grupo exigido. */
  function refusals(regra: Regra): { label: string; role: "owner" | "staff" | null; perms: Permission[] | null; mustChange?: boolean }[] {
    if ("publico" in regra) return [];
    const list: { label: string; role: "owner" | "staff" | null; perms: Permission[] | null; mustChange?: boolean }[] = [{ label: "sem sessão", role: null, perms: null }];
    if ("conta" in regra) return list;
    list.push({ label: "senha provisória", role: "owner", perms: null, mustChange: true });
    if ("owner" in regra) list.push({ label: "funcionário com tudo", role: "staff", perms: ALL });
    if ("exige" in regra) for (const g of regra.exige) list.push({ label: `sem ${typeof g === "string" ? g : g.join(" nem ")}`, role: "staff", perms: without(g) });
    return list;
  }

  /** Quem pode: o mínimo que a regra pede, para provar que a lista basta. */
  function allowed(regra: Regra, extra: Permission[] = []): { role: "owner" | "staff"; perms: Permission[] | null } {
    if ("owner" in regra) return { role: "owner", perms: null };
    if ("exige" in regra) return { role: "staff", perms: normalizePermissions([...regra.exige.map((g) => (typeof g === "string" ? g : g[0])), ...extra]) };
    return { role: "staff", perms: normalizePermissions(extra) };
  }

  const show = (v: unknown) => {
    try {
      return JSON.stringify(v, (_k, x) => (typeof x === "object" && x && "$$typeof" in x ? "<elemento>" : x)).slice(0, 400);
    } catch {
      return String(v).slice(0, 400);
    }
  };

  // ------------------------------------------------------------------ 1. completude
  describe("completude", () => {
    it("toda ação do servidor está na tabela, e a tabela não cita ação que não existe", () => {
      expect(inv.inline, "ação com 'use server' dentro de função: declare num módulo de ações").toEqual([]);
      const declared = Object.keys(ACOES).sort();
      expect(inv.actions.filter((k) => !declared.includes(k)), "ações sem entrada em tests/matriz/tabela.ts").toEqual([]);
      expect(declared.filter((k) => !inv.actions.includes(k)), "entradas sem ação correspondente").toEqual([]);
    });
    it("toda página e rota está na tabela", () => {
      expect(inv.pages.filter((k) => !(k in PAGINAS)), "páginas sem entrada").toEqual([]);
      expect(Object.keys(PAGINAS).filter((k) => !inv.pages.includes(k)), "entradas de página sem arquivo").toEqual([]);
      expect(inv.routes.filter((k) => !(k in ROTAS)), "rotas sem entrada").toEqual([]);
      expect(Object.keys(ROTAS).filter((k) => !inv.routes.includes(k)), "entradas de rota sem arquivo").toEqual([]);
    });
    it("os acessos citados existem", () => {
      const rules = [...Object.values(ACOES), ...Object.values(PAGINAS), ...Object.values(ROTAS)].map((e) => e.regra);
      for (const r of rules) if ("exige" in r) for (const g of r.exige) for (const p of typeof g === "string" ? [g] : g) expect(ALL).toContain(p);
    });
  });

  // ------------------------------------------------------------------ 2–4. ações
  describe("ações do servidor", () => {
    for (const [key, acao] of Object.entries(ACOES)) {
      const [file] = key.split("#");
      if ("publico" in acao.regra) continue;

      describe(key, () => {
        for (const c of refusals(acao.regra)) {
          it(`recusa ${c.label}`, async () => {
            const a = await fresh("A");
            if (c.role) await signIn(a.actor.id, a.companyId, c.role, c.perms, c.mustChange);
            await acao.preparar?.(a, a.actor.id);
            const before = await snapshot(a.companyId);
            const mod = await load(file);
            const r = await run(() => acao.chamar(mod, a));
            if (r.error) throw r.error;
            expect(await snapshot(a.companyId), "a recusa gravou algo").toBe(before);
            expect(spies.calls, "a recusa chegou ao envio fiscal").toBe(0);
            if (acao.revela) expect(acao.revela(r.value, a), "a recusa devolveu dado da empresa").toBe(false);
          });
        }

        it("permite com o acesso mínimo (controle positivo)", async () => {
          const a = await fresh("A");
          const ok = allowed(acao.regra, acao.positivo);
          await signIn(a.actor.id, a.companyId, ok.role, ok.perms);
          await acao.preparar?.(a, a.actor.id);
          const before = await snapshot(a.companyId);
          const mod = await load(file);
          const r = await run(() => acao.chamar(mod, a));
          if (r.error) throw r.error;
          expect(isGuardRedirect(r) && r.redirect !== acao.okRedirect, `foi recusada: ${show(r)}`).toBe(false);
          if (acao.muda) expect((await snapshot(a.companyId)) !== before || spies.calls > 0, `não gravou nada: ${show(r)}`).toBe(true);
          if (acao.revela) expect(acao.revela(r.value, a), `não devolveu o dado: ${show(r)}`).toBe(true);
        });

        if (acao.escopo) {
          it("não alcança registro de outra empresa", async () => {
            const a = await fresh("A");
            const b = await fresh("B");
            await signIn(a.owner.id, a.companyId, "owner", null);
            await acao.preparar?.(b, b.actor.id);
            const beforeB = await snapshot(b.companyId);
            const mod = await load(file);
            const r = await run(() => acao.chamar(mod, b));
            if (r.error && !(r.error instanceof Error && /violates foreign key|not found|não encontrad/i.test(r.error.message))) throw r.error;
            expect(await snapshot(b.companyId), "mexeu na outra empresa").toBe(beforeB);
            expect(spies.calls, "chegou ao envio fiscal com nota de outra empresa").toBe(0);
            if (acao.revela) expect(acao.revela(r.value, b), "devolveu dado da outra empresa").toBe(false);
            expect(JSON.stringify(r.value ?? null).includes(b.marca), "a resposta cita a outra empresa").toBe(false);
            const ownRows = await snapshot(a.companyId);
            const foreignIds = [b.customer.id, b.product.id, b.ingredient.id, b.service.id, b.professional.id, b.supplier.id, b.fn.id, b.mySale.id, b.purchase.id];
            expect(foreignIds.filter((id) => ownRows.includes(id)), "gravou na própria empresa referência à outra").toEqual([]);
          });
        }
      });
    }
  });

  // ------------------------------------------------------------------ páginas
  describe("páginas", () => {
    for (const [file, page] of Object.entries(PAGINAS)) {
      if ("publico" in page.regra) continue;
      const call = async (a: Seeded) => {
        const mod = await load(file);
        return run(() => mod.default({ params: Promise.resolve(page.params?.(a) ?? {}), searchParams: Promise.resolve({}) }));
      };
      describe(file, () => {
        for (const c of refusals(page.regra)) {
          it(`recusa ${c.label}`, async () => {
            const a = await fresh("A");
            await page.preparar?.(a);
            if (c.role) await signIn(a.actor.id, a.companyId, c.role, c.perms, c.mustChange);
            const r = await call(a);
            expect(isGuardRedirect(r) || r.notFound, `abriu: ${show(r)}`).toBe(true);
          });
        }
        it("abre com o acesso mínimo", async () => {
          const a = await fresh("A");
          await page.preparar?.(a);
          const ok = allowed(page.regra);
          await signIn(a.actor.id, a.companyId, ok.role, ok.perms, page.provisoria);
          const r = await call(a);
          if (r.error) throw r.error;
          expect(isGuardRedirect(r) || r.notFound, `não abriu: ${show(r)}`).toBeFalsy();
        });
        if (page.params) {
          it("não abre registro de outra empresa", async () => {
            const a = await fresh("A");
            const b = await fresh("B");
            await page.preparar?.(a);
            await signIn(a.owner.id, a.companyId, "owner", null);
            const r = await call(b);
            expect(r.notFound || isGuardRedirect(r), `abriu registro da outra empresa: ${show(r)}`).toBe(true);
          });
        }
      });
    }
  });

  // ------------------------------------------------------------------ rotas
  describe("rotas", () => {
    for (const [key, route] of Object.entries(ROTAS)) {
      const [file, method] = key.split("#");
      const call = async (a: Seeded) => {
        const mod = await load(file);
        return run(async () => {
          const res: Response = await mod[method](new NextRequest(route.url(a)), { params: Promise.resolve(route.params?.(a) ?? {}) });
          return { status: res.status, body: await res.text() };
        });
      };
      const blocked = (r: { value?: unknown; redirect?: string; notFound?: boolean }, a: Seeded) => {
        if (r.notFound || isGuardRedirect(r)) return true;
        const v = r.value as { status: number; body: string } | undefined;
        return Boolean(v) && v!.status >= 400 && !v!.body.includes(a.marca);
      };
      describe(key, () => {
        if ("publico" in route.regra) {
          it("é pública e não revela dado de empresa", async () => {
            const a = await fresh("A");
            const r = await call(a);
            expect(JSON.stringify(r).includes(a.marca)).toBe(false);
          });
          return;
        }
        for (const c of refusals(route.regra)) {
          it(`recusa ${c.label}`, async () => {
            const a = await fresh("A");
            await route.preparar?.(a);
            if (c.role) await signIn(a.actor.id, a.companyId, c.role, c.perms, c.mustChange);
            const r = await call(a);
            expect(blocked(r, a), `respondeu: ${show(r)}`).toBe(true);
          });
        }
        it("responde com o acesso mínimo", async () => {
          const a = await fresh("A");
          await route.preparar?.(a);
          const ok = allowed(route.regra);
          await signIn(a.actor.id, a.companyId, ok.role, ok.perms);
          const r = await call(a);
          if (r.error) throw r.error;
          expect(blocked(r, a), `recusou: ${show(r)}`).toBe(false);
        });
        if (route.params) {
          it("não responde registro de outra empresa", async () => {
            const a = await fresh("A");
            const b = await fresh("B");
            await signIn(a.owner.id, a.companyId, "owner", null);
            const r = await call(b);
            expect(JSON.stringify(r).includes(b.marca), "respondeu dado da outra empresa").toBe(false);
          });
        }
      });
    }
  });

  it("a matriz usa a regra real: can() concorda com os grupos (sanidade)", () => {
    for (const p of ALL) expect(can({ role: "staff", permissions: without(p) }, p)).toBe(false);
  });
});
