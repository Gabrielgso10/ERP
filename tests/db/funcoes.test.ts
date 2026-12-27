/** Funções da empresa: cadastro, preenchimento, ajuste individual, edição, exclusão e limites de quem concede. */
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { randomUUID } from "node:crypto";

const current = vi.hoisted(() => ({ session: null as unknown }));

vi.mock("server-only", () => ({}));
vi.mock("next/cache", () => ({ revalidatePath: () => {} }));
vi.mock("next/navigation", () => ({
  redirect: (to: string) => {
    throw new Error(`redirect ${to}`);
  },
}));
vi.mock("@/server/auth", async () => {
  const { can } = await import("@/lib/permissions");
  return {
    requirePermission: async (p: never) => {
      if (!can(current.session as never, p)) throw new Error("redirect /painel");
      return current.session;
    },
    companyNames: async () => [],
    hashPassword: async () => "hash",
  };
});

const hasDb = Boolean(process.env.DATABASE_URL);

describe.skipIf(!hasDb)("funções da empresa", async () => {
  const { db, schema } = await import("@/db");
  const { and, eq, inArray } = await import("drizzle-orm");
  const { createFunction, createMember, deleteFunction, resetMemberPassword, updateFunction, updateMember } = await import("@/app/(app)/equipe/actions");
  const u = schema.users;
  const f = schema.jobFunctions;
  const companyId: string = randomUUID();
  const otherCompany = randomUUID();
  const extra: string[] = [];
  let ownerId = "";

  const form = (values: Record<string, string | string[]>) => {
    const data = new FormData();
    for (const [k, v] of Object.entries(values)) for (const item of [v].flat()) data.append(k, item);
    return data;
  };
  const email = () => `p-${randomUUID()}@exemplo.test`;
  const actAs = (who: { id: string; role?: string; permissions?: string[] | null; functionId?: string | null }, company = companyId) => {
    current.session = { userId: who.id, companyId: company, role: who.role ?? "staff", permissions: who.permissions ?? null, functionId: who.functionId ?? null, name: "Eu", ver: 1 };
  };
  const asOwner = () => actAs({ id: ownerId, role: "owner" });
  const addPerson = async (values: Partial<typeof u.$inferInsert>) =>
    (await db.insert(u).values({ companyId, name: "Pessoa", email: email(), passwordHash: "x", role: "staff", ...values }).returning())[0];
  const addFunction = async (name: string, permissions: string[], company = companyId) =>
    (await db.insert(f).values({ companyId: company, name: `${name} ${randomUUID().slice(0, 8)}`, permissions }).returning())[0];
  const read = async (id: string) => (await db.select().from(u).where(eq(u.id, id)))[0];
  const redirected = (p: Promise<unknown>) => expect(p).rejects.toThrow(/redirect/);

  beforeAll(async () => {
    await db.insert(schema.companies).values([
      { id: companyId, name: "Funções" },
      { id: otherCompany, name: "Outra" },
    ]);
    ownerId = (await addPerson({ role: "owner" })).id;
  });
  afterAll(async () => {
    await db.delete(schema.companies).where(inArray(schema.companies.id, [companyId, otherCompany, ...extra]));
  });
  beforeEach(asOwner);

  const newMember = (values: Record<string, string | string[]>) => createMember({}, form({ name: "Nova Pessoa", password: "vitrine-4826", ...values }));

  it("empresa nova não tem função nenhuma; a função nasce junto com a pessoa e fica para a próxima", async () => {
    expect(await db.select().from(f).where(eq(f.companyId, companyId))).toHaveLength(0);
    const first = email();
    await redirected(newMember({ email: first, function: "new", functionName: "  Balconista   da manhã ", permissions: ["vender", "relatorios"] }));
    const [fn] = await db.select().from(f).where(eq(f.companyId, companyId));
    // "relatorios" traz junto o que precisa.
    expect(fn).toMatchObject({ name: "Balconista da manhã", permissions: ["vender", "faturamento", "relatorios"] });
    const [person] = await db.select().from(u).where(eq(u.email, first));
    expect(person).toMatchObject({ role: "staff", functionId: fn.id, permissions: fn.permissions, mustChangePassword: true });

    // Mesmo nome com outra caixa: recusa e não cadastra a pessoa pela metade.
    const second = email();
    const res = await newMember({ email: second, function: "new", functionName: "BALCONISTA DA MANHÃ", permissions: "vender" });
    expect(res.errors?.functionName).toMatch(/Já existe/);
    expect(await db.select().from(u).where(eq(u.email, second))).toHaveLength(0);
  });

  it("recusa cadastro sem função, sem acesso, com nome reservado ou com função de outra empresa", async () => {
    const alien = await addFunction("Alheia", ["vender"], otherCompany);
    const base = { email: email(), permissions: "vender" };
    expect((await newMember({ ...base })).errors?.function).toBeTruthy();
    expect((await newMember({ ...base, function: "none" })).errors?.function).toBeTruthy();
    expect((await newMember({ ...base, function: "admin" })).errors?.function).toBeTruthy();
    expect((await newMember({ ...base, function: "new", functionName: "Administrador" })).errors?.functionName).toMatch(/reservado/);
    expect((await newMember({ email: base.email, function: "new", functionName: "Vazia" })).errors?.permissions).toBeTruthy();
    expect((await newMember({ ...base, function: alien.id })).errors?.function).toMatch(/não existe/);
    expect((await updateFunction(alien.id, {}, form({ name: "Tomada", permissions: "vender" }))).message).toMatch(/não encontrada/);
    await redirected(deleteFunction(alien.id));
    expect(await db.select().from(f).where(eq(f.id, alien.id))).toHaveLength(1);
  });

  it("editar a função muda quem a segue e preserva quem foi ajustado", async () => {
    const fn = await addFunction("Caixa", ["vender"]);
    const follower = await addPerson({ functionId: fn.id, permissions: ["vender"] });
    const adjusted = await addPerson({ functionId: fn.id, permissions: ["vender", "clientes"] });
    const save = (permissions: string[], apply: boolean) =>
      updateFunction(fn.id, {}, form({ name: fn.name, permissions, ...(apply ? { applyToMembers: "on" } : {}) }));

    expect((await save(["vender", "caixa"], true)).message).toBe("Função salva. 1 pessoa atualizada.");
    expect((await read(follower.id)).permissions).toEqual(["vender", "caixa"]);
    expect((await read(adjusted.id)).permissions).toEqual(["vender", "clientes"]);
    expect((await save(["vender"], false)).message).toBe("Função salva.");
    expect((await read(follower.id)).permissions).toEqual(["vender", "caixa"]);

    // Quem ficou diferente, por ajuste ou pela função ter mudado, só iguala se for marcado pelo nome.
    expect((await save(["vender", "produtos"], true)).message).toBe("Função salva.");
    const align = await updateFunction(fn.id, {}, form({ name: fn.name, permissions: ["vender", "produtos"], align: follower.id }));
    expect(align.message).toBe("Função salva. 1 pessoa atualizada.");
    expect((await read(follower.id)).permissions).toEqual((await db.select().from(f).where(eq(f.id, fn.id)))[0].permissions);
    expect((await read(adjusted.id)).permissions).toEqual(["vender", "clientes"]);
  });

  it("igualar à função não alcança quem é de outra função nem quem tem mais acesso do que quem edita", async () => {
    const fn = await addFunction("Balcão", ["vender"]);
    const other = await addPerson({ permissions: ["clientes"] });
    const senior = await addPerson({ functionId: fn.id, permissions: ["vender", "financeiro"] });
    const align = (id: string) => updateFunction(fn.id, {}, form({ name: fn.name, permissions: "vender", align: id }));
    expect((await align(other.id)).message).toBe("Função salva.");
    actAs(await addPerson({ permissions: ["vender", "equipe"] }));
    expect((await align(senior.id)).message).toMatch(/que você não tem/);
    expect((await read(other.id)).permissions).toEqual(["clientes"]);
    expect((await read(senior.id)).permissions).toEqual(["vender", "financeiro"]);
  });

  it("excluir a função não muda o acesso de ninguém", async () => {
    const fn = await addFunction("Temporária", ["vender"]);
    const person = await addPerson({ functionId: fn.id, permissions: ["vender"] });
    await redirected(deleteFunction(fn.id));
    expect(await read(person.id)).toMatchObject({ functionId: null, permissions: ["vender"], active: true, sessionVersion: person.sessionVersion });
  });

  it("quem já tinha login não muda de acesso até alguém escolher, e salvar sem mexer não tira nada", async () => {
    const { effectivePermissions } = await import("@/lib/permissions");
    const old = await addPerson({ permissions: null });
    const manager = await addPerson({ role: "admin" });
    for (const who of [old, manager]) {
      const before = effectivePermissions(who);
      const res = await updateMember(who.id, {}, form({ name: "Mesmo", function: "none", permissions: before, active: "on" }));
      expect(res.ok).toBe(true);
      const after = await read(who.id);
      expect(effectivePermissions(after)).toEqual(before);
      expect(after).toMatchObject({ role: "staff", sessionVersion: who.sessionVersion });
    }
  });

  it("quem cuida da equipe não passa dos próprios acessos por nenhum caminho", async () => {
    const mine = await addFunction("Líder", ["vender", "equipe"]);
    const office = await addFunction("Escritório", ["faturamento", "financeiro"]);
    const small = await addFunction("Balcão", ["vender"]);
    const lead = await addPerson({ functionId: mine.id, permissions: ["vender", "equipe"] });
    const boss = await addPerson({ permissions: ["faturamento", "financeiro"] });
    const helper = await addPerson({ permissions: ["vender"] });
    actAs(lead);

    expect((await newMember({ email: email(), function: "owner" })).errors?.function).toMatch(/administrador/);
    expect((await newMember({ email: email(), function: office.id, permissions: ["financeiro"] })).errors?.permissions).toMatch(/também tem/);
    expect((await createFunction({}, form({ name: "Atalho", permissions: "configuracoes" }))).errors?.permissions).toMatch(/também tem/);
    expect((await updateFunction(small.id, {}, form({ name: small.name, permissions: ["vender", "financeiro"], applyToMembers: "on" }))).message).toMatch(/também tem/);
    expect((await updateFunction(mine.id, {}, form({ name: "Minha", permissions: "vender" }))).message).toMatch(/própria função/);
    await redirected(deleteFunction(office.id));
    expect(await db.select().from(f).where(and(eq(f.id, office.id), eq(f.companyId, companyId)))).toHaveLength(1);

    const edit = (id: string, values: Record<string, string | string[]>) => updateMember(id, {}, form({ name: "Xis", active: "on", ...values }));
    expect((await edit(helper.id, { function: "none", permissions: ["vender", "caixa"] })).message).toMatch(/também tem/);
    expect((await edit(helper.id, { function: "owner" })).message).toMatch(/administrador/);
    expect((await edit(boss.id, { function: "none", permissions: "vender" })).message).toMatch(/que você não tem/);
    expect((await resetMemberPassword(boss.id, {}, form({ password: "vitrine-4826" }))).message).toMatch(/que você não tem/);
    expect((await resetMemberPassword(ownerId, {}, form({ password: "vitrine-4826" }))).message).toMatch(/administrador/);

    // No próprio cadastro só o nome muda, mesmo que o formulário traga acessos.
    expect((await edit(lead.id, { function: "owner", permissions: "financeiro" })).ok).toBe(true);
    expect(await read(lead.id)).toMatchObject({ name: "Xis", role: "staff", functionId: mine.id, permissions: ["vender", "equipe"] });
    expect((await edit(helper.id, { function: small.id, permissions: "vender" })).ok).toBe(true);
    expect(await read(helper.id)).toMatchObject({ functionId: small.id });
  });

  it("quem definiu a senha provisória não herda por ela o acesso que a pessoa ganhar depois", async () => {
    const lead = await addPerson({ permissions: ["vender", "equipe"] });
    const fn = await addFunction("Aprendiz", ["vender"]);
    const helper = await addPerson({ functionId: fn.id, permissions: ["vender"] });
    actAs(lead);
    expect((await resetMemberPassword(helper.id, {}, form({ password: "vitrine-4826" }))).ok).toBe(true);
    asOwner();
    const save = (values: Record<string, string | string[]>) => updateMember(helper.id, {}, form({ name: "Pessoa", active: "on", ...values }));
    expect((await save({ function: "owner" })).message).toMatch(/senha provisória/);
    expect((await save({ function: fn.id, permissions: ["vender", "financeiro"] })).message).toMatch(/senha provisória/);
    const grow = () => updateFunction(fn.id, {}, form({ name: fn.name, permissions: ["vender", "financeiro"], applyToMembers: "on" }));
    expect((await grow()).message).toMatch(/senha provisória/);
    expect((await db.select().from(f).where(eq(f.id, fn.id)))[0].permissions).toEqual(["vender"]);
    // O administrador define outra senha: aí pode.
    expect((await resetMemberPassword(helper.id, {}, form({ password: "vitrine-4826" }))).ok).toBe(true);
    expect((await grow()).ok).toBe(true);
    expect((await save({ function: "owner" })).ok).toBe(true);
  });

  it("dois administradores que se rebaixam ao mesmo tempo não deixam a empresa sem nenhum", async () => {
    for (let i = 0; i < 10; i++) {
      const [company] = await db.insert(schema.companies).values({ name: "Corrida" }).returning();
      extra.push(company.id);
      const a = await addPerson({ companyId: company.id, role: "owner" });
      const b = await addPerson({ companyId: company.id, role: "owner" });
      const demote = (from: typeof a, to: typeof a) => {
        actAs(from, company.id);
        return updateMember(to.id, {}, form({ name: "Pessoa", function: "none", permissions: "vender", active: "on" }));
      };
      const results = await Promise.all([demote(a, b), demote(b, a)]);
      expect(results.filter((r) => r.ok)).toHaveLength(1);
      const left = await db.select().from(u).where(and(eq(u.companyId, company.id), eq(u.role, "owner")));
      expect(left).toHaveLength(1);
    }
  });

  it("restaurar a senha disputando com a promoção a administrador nunca entrega a conta", async () => {
    const lead = await addPerson({ permissions: ["vender", "equipe"] });
    for (let i = 0; i < 10; i++) {
      const helper = await addPerson({ permissions: ["vender"] });
      actAs(lead);
      const reset = resetMemberPassword(helper.id, {}, form({ password: "vitrine-4826" }));
      asOwner();
      const [r] = await Promise.all([reset, updateMember(helper.id, {}, form({ name: "Pessoa", function: "owner", active: "on" }))]);
      expect(r.ok === true && (await read(helper.id)).role === "owner").toBe(false);
    }
  });

  it("com a nota em produção, só o administrador muda a parte fiscal", async () => {
    const { removeCertificate, saveFiscalSettings } = await import("@/app/(app)/configuracoes/fiscal/actions");
    const s = schema.fiscalSettings;
    const settings = async () => (await db.select().from(s).where(eq(s.companyId, companyId)))[0];
    await db.insert(s).values({ companyId, environment: "producao", certSubject: "Empresa" });
    const values = { environment: "simulacao", crt: "1", simplesOption: "3", nfceSeries: "1", dpsSeries: "1", defaultCfop: "5102", defaultCsosn: "102" };
    actAs(await addPerson({ permissions: ["configuracoes"] }));
    await removeCertificate();
    expect((await saveFiscalSettings({}, form(values))).message).toMatch(/Só o administrador/);
    expect(await settings()).toMatchObject({ environment: "producao", certSubject: "Empresa" });
    asOwner();
    await removeCertificate();
    expect(await settings()).toMatchObject({ environment: "simulacao", certSubject: null });
    actAs(await addPerson({ permissions: ["configuracoes"] }));
    expect(await saveFiscalSettings({}, form(values))).toMatchObject({ ok: true });
  });

  it("sem o acesso à equipe, nenhuma ação abre", async () => {
    actAs({ id: randomUUID(), permissions: ["vender", "configuracoes"] });
    await redirected(createFunction({}, form({ name: "Nova", permissions: "vender" })));
    await redirected(newMember({ email: email(), function: "new", functionName: "Nova", permissions: "vender" }));
  });

  it("o histórico segue a ordem real, mesmo quando a transação começou antes e gravou depois", async () => {
    const { recordAccessEvent, listAccessEvents } = await import("@/server/access-events");
    const person = await addPerson({});
    const event = { companyId, userId: person.id, actorId: ownerId };
    await db.transaction(async (late) => {
      await late.select({ id: u.id }).from(u).where(eq(u.id, person.id));
      await db.transaction((early) => recordAccessEvent({ ...event, event: "senha_restaurada" }, early));
      await recordAccessEvent({ ...event, event: "desbloqueado" }, late);
    });
    expect((await listAccessEvents(companyId, person.id)).map((e) => e.event)).toEqual(["desbloqueado", "senha_restaurada"]);
  });
});
