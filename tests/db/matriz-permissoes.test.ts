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

const jar = vi.hoisted(() => ({ token: undefined as string | undefined, other: new Map<string, string>(), ip: "203.0.113.9" }));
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
  cookies: async () => {
    const read = (n: string) => (n === "erp_session" ? jar.token : jar.other.get(n));
    return {
      get: (n: string) => (read(n) ? { name: n, value: read(n)! } : undefined),
      getAll: () => [...(jar.token ? [["erp_session", jar.token]] : []), ...jar.other].map(([name, value]) => ({ name, value })),
      has: (n: string) => Boolean(read(n)),
      set: (n: string, v: string) => (n === "erp_session" ? (jar.token = v) : jar.other.set(n, v)),
      delete: (n: string) => (n === "erp_session" ? (jar.token = undefined) : jar.other.delete(n)),
    };
  },
  headers: async () => new Headers({ "user-agent": "matriz", "x-forwarded-for": jar.ip }),
}));
vi.mock("@/server/fiscal/emit", async (importOriginal) => {
  const real = await importOriginal<typeof import("@/server/fiscal/emit")>();
  const spy =
    (name: string) =>
    async () => {
      spies.calls++;
      return name === "transmitContingency" ? { sent: 0, failed: 0, total: 0 } : { id: "x", status: "autorizado", message: "ok" };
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
  const { ACOES, PAGINAS, ROTAS, PNG, SENHA } = await import("../matriz/tabela");
  const { rememberCompany } = await import("@/server/branding");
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
    jar.other.clear();
    // Um IP por teste: o limite de tentativas de login e de recuperação não vaza de um teste para outro.
    jar.ip = `198.51.${Math.floor(Math.random() * 255)}.${Math.floor(Math.random() * 255)}`;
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

  type Permitido = { label: string; role: "owner" | "staff"; perms: Permission[] | null };
  /** Quem pode: o mínimo que a regra pede, uma vez para cada alternativa de cada grupo "um ou outro". */
  function allowedVariants(regra: Regra, extra: Permission[] = []): Permitido[] {
    if ("owner" in regra) return [{ label: "dono", role: "owner", perms: null }];
    if (!("exige" in regra)) return [{ label: "funcionário sem acessos", role: "staff", perms: normalizePermissions(extra) }];
    let combos: Permission[][] = [[]];
    for (const g of regra.exige) {
      const alts = typeof g === "string" ? [g] : [...g];
      combos = combos.flatMap((c) => alts.map((p) => [...c, p as Permission]));
    }
    return combos.map((c) => ({ label: c.join(" + "), role: "staff", perms: normalizePermissions([...c, ...extra]) }));
  }

  /**
   * Classifica a resposta de uma ação. Recusa, "não encontrado", entrada inválida e erro são coisas diferentes:
   * a matriz não aceita uma no lugar da outra.
   */
  const ACESSO = /seu acesso|só o administrador|só do administrador|não permite/i;
  const AUSENTE = /não encontrad|não existe/i;
  type Run = { value?: unknown; redirect?: string; notFound?: boolean; error?: unknown };
  function kind(r: Run): "guarda" | "recusa" | "ausente" | "invalido" | "sucesso" | "vazio" | "erro" {
    if (r.error) return "erro";
    if (r.notFound) return "ausente";
    if (r.redirect) return isGuardRedirect(r) ? "guarda" : "sucesso";
    const v = r.value as { ok?: boolean; message?: string; error?: string; errors?: Record<string, string> } | null | undefined;
    if (v == null) return "vazio";
    if (typeof v !== "object") return "sucesso";
    const text = [v.message, v.error, ...Object.values(v.errors ?? {})].filter(Boolean).join(" ");
    if (v.ok === true) return "sucesso";
    if (ACESSO.test(text)) return "recusa";
    if (AUSENTE.test(text)) return "ausente";
    if (v.ok === false || v.errors || v.message || v.error) return "invalido";
    return Object.keys(v).length ? "sucesso" : "vazio";
  }
  /** Confere a recusa silenciosa declarada: o redirecionamento exato ou nenhuma resposta. */
  function silent(r: Run, decl: string | ((a: Seeded) => string) | undefined, a: Seeded) {
    if (!decl) return false;
    const want = typeof decl === "function" ? decl(a) : decl;
    return want === "vazio" ? kind(r) === "vazio" : r.redirect === want;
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
            const k = kind(r);
            expect(k === "guarda" || k === "recusa" || silent(r, acao.recusaSilenciosa, a), `não foi uma recusa explícita (${k}): ${show(r)}`).toBe(true);
            expect(await snapshot(a.companyId), "a recusa gravou algo").toBe(before);
            expect(spies.calls, "a recusa chegou ao envio fiscal").toBe(0);
            if (acao.revela) expect(acao.revela(r.value, a), "a recusa devolveu dado da empresa").toBe(false);
          });
        }

        for (const ok of allowedVariants(acao.regra, acao.positivo)) {
          it(`permite com o acesso mínimo: ${ok.label} (controle positivo)`, async () => {
            const a = await fresh("A");
            await signIn(a.actor.id, a.companyId, ok.role, ok.perms);
            await acao.preparar?.(a, a.actor.id);
            const before = await snapshot(a.companyId);
            const mod = await load(file);
            const r = await run(() => acao.chamar(mod, a));
            if (r.error) throw r.error;
            const k = kind(r);
            const success = acao.okRedirect ? r.redirect === acao.okRedirect : k === "sucesso" || (acao.sucessoVazio === true && k === "vazio");
            expect(success, `não foi um sucesso (${k}): ${show(r)}`).toBe(true);
            if (acao.muda) expect((await snapshot(a.companyId)) !== before || spies.calls > 0, `não gravou nada: ${show(r)}`).toBe(true);
            if (acao.revela) expect(acao.revela(r.value, a), `não devolveu o dado: ${show(r)}`).toBe(true);
          });
        }

        if (acao.escopo) {
          it("não alcança registro de outra empresa", async () => {
            const a = await fresh("A");
            const b = await fresh("B");
            await signIn(a.owner.id, a.companyId, "owner", null);
            await acao.preparar?.(b, b.actor.id);
            const beforeA = await snapshot(a.companyId);
            const beforeB = await snapshot(b.companyId);
            const mod = await load(file);
            const r = await run(() => acao.chamar(mod, b));
            if (r.error) throw r.error;
            const k = kind(r);
            const refused =
              k === "ausente" || k === "guarda" || silent(r, acao.idorSilencioso, b) || (acao.idorVazio?.(r.value) ?? false) || (acao.idorGravaSemVinculo === true && k === "sucesso");
            expect(refused, `não recusou o registro alheio (${k}): ${show(r)}`).toBe(true);
            expect(await snapshot(b.companyId), "mexeu na outra empresa").toBe(beforeB);
            if (!acao.idorGravaSemVinculo) expect(await snapshot(a.companyId), "gravou na própria empresa a partir de registro alheio").toBe(beforeA);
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

  /**
   * Abre a árvore que a página devolve: componentes de servidor assíncronos são chamados (eles buscam os
   * dados), componentes de cliente ficam como estão, com as props que receberam. Serve para procurar no
   * resultado o que a tela mostraria.
   */
  async function resolveTree(node: unknown, depth = 0): Promise<unknown> {
    if (depth > 40 || node == null || typeof node !== "object") return node;
    if (Array.isArray(node)) return Promise.all(node.map((n) => resolveTree(n, depth + 1)));
    if (node instanceof Promise) return resolveTree(await node, depth + 1);
    const el = node as { $$typeof?: symbol; type?: unknown; props?: Record<string, unknown> };
    if (el.$$typeof && typeof el.type === "function" && el.type.constructor.name === "AsyncFunction") {
      try {
        return resolveTree(await (el.type as (p: unknown) => Promise<unknown>)(el.props), depth + 1);
      } catch (err) {
        const e = err as { redirectTo?: string; notFound?: boolean };
        if (e?.redirectTo || e?.notFound) return null;
        throw err;
      }
    }
    if (el.$$typeof && el.props) {
      const props: Record<string, unknown> = {};
      for (const [k, v] of Object.entries(el.props)) props[k] = await resolveTree(v, depth + 1);
      return { type: typeof el.type === "string" ? el.type : "componente", props };
    }
    if (el.$$typeof) return null;
    return node;
  }
  const text = (tree: unknown) => JSON.stringify(tree, (_k, v) => (typeof v === "bigint" ? String(v) : typeof v === "function" ? undefined : v)) ?? "";

  // ------------------------------------------------------------------ páginas
  describe("páginas", () => {
    for (const [file, page] of Object.entries(PAGINAS)) {
      const call = async (a: Seeded) => {
        const mod = await load(file);
        return run(() => mod.default({ params: Promise.resolve(page.params?.(a) ?? {}), searchParams: Promise.resolve({ ...(page.busca ?? {}) }) }));
      };
      if ("publico" in page.regra) {
        it(`${file} é pública: abre sem sessão e sem dado de empresa`, async () => {
          const a = await fresh("A");
          const r = await call(a);
          if (r.error) throw r.error;
          expect(r.value != null || r.redirect !== undefined, `não respondeu: ${show(r)}`).toBe(true);
          expect(show(r).includes(a.marca), "mostrou dado de empresa").toBe(false);
        });
        continue;
      }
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
        for (const ok of allowedVariants(page.regra)) {
          it(`abre com o acesso mínimo: ${ok.label}`, async () => {
            const a = await fresh("A");
            await page.preparar?.(a);
            await signIn(a.actor.id, a.companyId, ok.role, ok.perms, page.provisoria);
            const r = await call(a);
            if (r.error) throw r.error;
            expect(r.redirect === undefined && !r.notFound && r.value != null, `não abriu: ${show(r)}`).toBe(true);
          });
        }
        it("não mostra dado de outra empresa", async () => {
          const a = await fresh("A");
          const b = await fresh("B");
          await page.preparar?.(a);
          await signIn(a.owner.id, a.companyId, "owner", null, page.provisoria);
          const r = await call(a);
          if (r.error) throw r.error;
          const shown = text(await resolveTree(r.value));
          if (!page.semDado) expect(shown.includes(a.marca), "a tela não mostrou nem o dado da própria empresa: a busca abaixo não provaria nada").toBe(true);
          expect(shown.includes(b.marca), "a tela da empresa A mostra dado da empresa B").toBe(false);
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
  async function hit(key: string, a: Seeded, url?: string, params?: Record<string, string>) {
    const route = ROTAS[key];
    const [file, method] = key.split("#");
    const mod = await load(file);
    return run(async () => {
      const res: Response = await mod[method](new NextRequest(url ?? route.url(a)), { params: Promise.resolve(params ?? route.params?.(a) ?? {}) });
      const bytes = Buffer.from(await res.arrayBuffer());
      return { status: res.status, body: bytes.toString("utf8"), bytes, type: res.headers.get("content-type") };
    });
  }
  type Resp = { status: number; body: string; bytes: Buffer; type: string | null };
  /** Recusa de rota: sem exceção, um dos status previstos (nunca 500) e nada da empresa no corpo. */
  const refusedWith = (r: Run, codes: number[], a: Seeded) => {
    if (r.error) return false;
    const v = r.value as Resp | undefined;
    return Boolean(v) && codes.includes(v!.status) && !v!.body.includes(a.marca);
  };

  describe("rotas", () => {
    for (const [key, route] of Object.entries(ROTAS)) {
      describe(key, () => {
        if ("publico" in route.regra) {
          it("é pública: cumpre o contrato e não revela dado de empresa", async () => {
            const a = await fresh("A");
            const r = await hit(key, a);
            if (r.error) throw r.error;
            const v = r.value as Resp;
            expect(route.espera(v, a), `contrato: ${show(v.body)}`).toBe(true);
            expect(v.body.includes(a.marca)).toBe(false);
          });
          return;
        }
        for (const c of refusals(route.regra)) {
          it(`recusa ${c.label}`, async () => {
            const a = await fresh("A");
            await route.preparar?.(a);
            if (c.role) await signIn(a.actor.id, a.companyId, c.role, c.perms, c.mustChange);
            const r = await hit(key, a);
            expect(refusedWith(r, route.recusa, a), `respondeu: ${show(r.error ? String(r.error) : r)}`).toBe(true);
          });
        }
        for (const ok of allowedVariants(route.regra)) {
          it(`responde com o acesso mínimo: ${ok.label}`, async () => {
            const a = await fresh("A");
            await route.preparar?.(a);
            await signIn(a.actor.id, a.companyId, ok.role, ok.perms);
            const r = await hit(key, a);
            if (r.error) throw r.error;
            expect(route.espera(r.value as Resp, a), `contrato: ${show(r)}`).toBe(true);
          });
        }
        if (route.params) {
          it("recusa com 404 o registro de outra empresa", async () => {
            const a = await fresh("A");
            const b = await fresh("B");
            await signIn(a.owner.id, a.companyId, "owner", null);
            const r = await hit(key, a, route.url(b), route.params!(b));
            if (r.error) throw r.error;
            const v = r.value as Resp;
            // A busca não recebe id: com o termo da outra empresa, responde vazio (contrato próprio).
            if (key.includes("/busca/")) expect(v.status === 200 && JSON.parse(v.body).length === 0, show(v.body)).toBe(true);
            else expect(v.status, show(v.body)).toBe(404);
            expect(v.body.includes(b.marca), "respondeu dado da outra empresa").toBe(false);
          });
        }
      });
    }

    describe("variantes", () => {
      const XML = "src/app/(app)/notas/[id]/xml/route.ts#GET";
      const BUSCA = "src/app/(app)/busca/[tipo]/route.ts#GET";
      const EXPORT = "src/app/(app)/relatorios/exportar/route.ts#GET";
      const LOGO = "src/app/logo/route.ts#GET";
      const xmlOf = (doc: { id: string }) => [`http://erp.test/notas/${doc.id}/xml`, { id: doc.id }] as const;

      it("XML: quem só vende baixa o da própria venda e não o da venda do colega", async () => {
        const a = await fresh("A");
        await signIn(a.actor.id, a.companyId, "staff", normalizePermissions(["vender"]));
        const own = (await hit(XML, a, ...xmlOf(a.simulatedDoc))).value as Resp;
        expect(own.status).toBe(200);
        expect(own.body).toContain('"venda": "própria"');
        const other = (await hit(XML, a, ...xmlOf(a.colleagueDoc))).value as Resp;
        expect(other.status).toBe(404);
        expect(other.body.includes(a.marca)).toBe(false);
      });
      for (const p of ["faturamento", "notas"] as const) {
        it(`XML: com ${p} baixa também o da venda do colega`, async () => {
          const a = await fresh("A");
          await signIn(a.actor.id, a.companyId, "staff", normalizePermissions([p]));
          const other = (await hit(XML, a, ...xmlOf(a.colleagueDoc))).value as Resp;
          expect(other.status).toBe(200);
          expect(other.body).toContain('"venda": "colega"');
        });
      }
      it("XML: id inválido e nota inexistente dão 404", async () => {
        const a = await fresh("A");
        await signIn(a.owner.id, a.companyId, "owner", null);
        for (const id of ["nao-e-uuid", "00000000-0000-4000-8000-000000000000"]) {
          const v = (await hit(XML, a, `http://erp.test/notas/${id}/xml`, { id })).value as Resp;
          expect(v.status).toBe(404);
        }
      });

      it("busca: termo sem resultado responde lista vazia, não erro", async () => {
        const a = await fresh("A");
        await signIn(a.owner.id, a.companyId, "owner", null);
        const v = (await hit(BUSCA, a, "http://erp.test/busca/clientes?q=nada-por-aqui-zz")).value as Resp;
        expect(v.status).toBe(200);
        expect(JSON.parse(v.body)).toEqual([]);
      });
      it("busca: produtos exige consulta e não mostra produto de outra empresa", async () => {
        const a = await fresh("A");
        const b = await fresh("B");
        await signIn(a.actor.id, a.companyId, "staff", without("consulta"));
        expect(((await hit(BUSCA, a, `http://erp.test/busca/produtos?q=${encodeURIComponent(a.marca)}`, { tipo: "produtos" })).value as Resp).status).toBe(403);
        await signIn(a.actor.id, a.companyId, "staff", normalizePermissions(["consulta"]));
        const own = (await hit(BUSCA, a, `http://erp.test/busca/produtos?q=${encodeURIComponent(a.marca)}`, { tipo: "produtos" })).value as Resp;
        expect(own.status).toBe(200);
        expect((JSON.parse(own.body) as { id: string }[]).some((o) => o.id === a.product.id)).toBe(true);
        const foreign = (await hit(BUSCA, a, `http://erp.test/busca/produtos?q=${encodeURIComponent(b.marca)}`, { tipo: "produtos" })).value as Resp;
        expect(foreign.status).toBe(200);
        expect(JSON.parse(foreign.body)).toEqual([]);
      });
      it("busca: quem só vende vê o nome do cliente, sem telefone", async () => {
        const a = await fresh("A");
        await signIn(a.actor.id, a.companyId, "staff", normalizePermissions(["vender"]));
        const v = (await hit(BUSCA, a)).value as Resp;
        const rows = JSON.parse(v.body) as { id: string; phone?: string }[];
        expect(rows.some((o) => o.id === a.customer.id)).toBe(true);
        expect(rows.every((o) => !("phone" in o))).toBe(true);
      });
      it("busca: tipo desconhecido dá 404", async () => {
        const a = await fresh("A");
        await signIn(a.owner.id, a.companyId, "owner", null);
        expect(((await hit(BUSCA, a, "http://erp.test/busca/senhas?q=a", { tipo: "senhas" })).value as Resp).status).toBe(404);
      });

      for (const por of ["dia", "produto", "servico", "profissional", "pagamento", "invalido"]) {
        it(`exportar: por=${por} responde CSV só da própria empresa`, async () => {
          const a = await fresh("A");
          const b = await fresh("B");
          await signIn(a.owner.id, a.companyId, "owner", null);
          const v = (await hit(EXPORT, a, `http://erp.test/relatorios/exportar?por=${por}`)).value as Resp;
          expect(v.status).toBe(200);
          expect(v.type).toMatch(/^text\/csv/);
          expect(v.body.split("\n").length).toBeGreaterThan(1);
          expect(v.body.includes(b.marca)).toBe(false);
        });
      }

      describe("logo", () => {
        const logoOf = async (a: Seeded) => {
          await db.insert(schema.companyLogos).values({ companyId: a.companyId, mime: "image/png", data: PNG });
        };
        it("sem cookie nenhum: 404", async () => {
          const a = await fresh("A");
          await logoOf(a);
          expect(((await hit(LOGO, a)).value as Resp).status).toBe(404);
        });
        it("cookie de sessão inválido e sem empresa lembrada: 404", async () => {
          const a = await fresh("A");
          await logoOf(a);
          jar.token = "invalido.invalido.invalido";
          expect(((await hit(LOGO, a)).value as Resp).status).toBe(404);
        });
        it("empresa lembrada neste aparelho, sem sessão: a logo dela", async () => {
          const a = await fresh("A");
          await logoOf(a);
          await rememberCompany(a.companyId);
          const v = (await hit(LOGO, a)).value as Resp;
          expect(v.status).toBe(200);
          expect(v.bytes.equals(PNG)).toBe(true);
        });
        it("cookie de empresa lembrada adulterado: 404", async () => {
          const a = await fresh("A");
          await logoOf(a);
          await rememberCompany(a.companyId);
          const [k, tok] = [...jar.other][0];
          jar.other.set(k, tok.slice(0, -4) + "AAAA");
          expect(((await hit(LOGO, a)).value as Resp).status).toBe(404);
        });
        it("sessão vale mais que a empresa lembrada", async () => {
          const a = await fresh("A");
          const b = await fresh("B");
          await logoOf(b);
          await rememberCompany(b.companyId);
          await signIn(a.owner.id, a.companyId, "owner", null);
          // A não tem logo: não pode cair na de B só porque B foi lembrada no aparelho.
          expect(((await hit(LOGO, a)).value as Resp).status).toBe(404);
        });
      });
    });
  });

  // ------------------------------------------------------------------ ações públicas (entrada)
  describe("ações públicas", () => {
    const AUTH = "src/app/(auth)/actions.ts";
    const { fd } = { fd: (o: Record<string, string>) => {
      const f = new FormData();
      for (const [k, v] of Object.entries(o)) f.set(k, v);
      return f;
    } };
    async function withPassword(userId: string) {
      const bcrypt = (await import("bcryptjs")).default;
      const [u] = await db.update(schema.users).set({ passwordHash: await bcrypt.hash(SENHA, 4), mustChangePassword: false }).where(eq(schema.users.id, userId)).returning();
      return u;
    }

    it("entrar com senha errada: recusa, sem sessão e sem mexer na empresa", async () => {
      const a = await fresh("A");
      const u = await withPassword(a.owner.id);
      const before = await snapshot(a.companyId);
      const mod = await load(AUTH);
      const r = await run(() => mod.loginAction({}, fd({ email: u.email, password: "errada-123456" })));
      expect((r.value as { message?: string }).message).toMatch(/incorret/i);
      expect(jar.token).toBeUndefined();
      expect(await snapshot(a.companyId)).toBe(before);
    });
    it("entrar com a senha certa: sessão da própria empresa", async () => {
      const a = await fresh("A");
      const u = await withPassword(a.owner.id);
      const mod = await load(AUTH);
      const r = await run(() => mod.loginAction({}, fd({ email: u.email, password: SENHA })));
      expect(r.redirect).toBe("/painel");
      const { verifySession } = await import("@/lib/session");
      expect((await verifySession(jar.token))?.companyId).toBe(a.companyId);
    });
    it("sair: apaga a sessão de quem chama e não mexe na empresa", async () => {
      const a = await fresh("A");
      await signIn(a.owner.id, a.companyId, "owner", null);
      const before = await snapshot(a.companyId);
      const mod = await load(AUTH);
      const r = await run(() => mod.logoutAction());
      expect(r.redirect).toBe("/login");
      expect(jar.token).toBeUndefined();
      expect(await snapshot(a.companyId)).toBe(before);
    });
    it("recuperar com código errado: recusa e não troca a senha", async () => {
      const a = await fresh("A");
      const u = await withPassword(a.owner.id);
      const before = await snapshot(a.companyId);
      const mod = await load(AUTH);
      const r = await run(() => mod.recoverPasswordAction({}, fd({ email: u.email, code: "AAAA-BBBB-CCCC", password: "Nova!Senha-2026x", confirm: "Nova!Senha-2026x" })));
      expect((r.value as { message?: string }).message).toMatch(/incorret/i);
      expect(await snapshot(a.companyId)).toBe(before);
    });
    it("cadastro: cria só a empresa nova e não toca em outra", async () => {
      const a = await fresh("A");
      const before = await snapshot(a.companyId);
      const mod = await load(AUTH);
      const email = `novo-${a.companyId.slice(0, 8)}@exemplo.test`;
      const r = await run(() => mod.signupAction({}, fd({ companyName: "Empresa Cadastro Teste", name: "Pessoa Cadastro", email, password: "Zebra#Lunar-9174q" })));
      expect(r.redirect, show(r)).toBe("/configurar");
      const [u] = await db.select().from(schema.users).where(eq(schema.users.email, email));
      created.push(u.companyId);
      expect(u.companyId).not.toBe(a.companyId);
      expect(u.role).toBe("owner");
      expect(await snapshot(a.companyId)).toBe(before);
    });
  });

  it("a matriz usa a regra real: can() concorda com os grupos (sanidade)", () => {
    for (const p of ALL) expect(can({ role: "staff", permissions: without(p) }, p)).toBe(false);
  });
});
