/** Bloqueio, desbloqueio, restauração e recuperação de senha, com as ações chamadas direto. */
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { randomUUID } from "node:crypto";
import { execFileSync } from "node:child_process";

const state = vi.hoisted(() => ({ session: null as unknown, ip: "", cookies: new Map<string, string>() }));

vi.mock("server-only", () => ({}));
vi.mock("next/cache", () => ({ revalidatePath: () => {} }));
vi.mock("next/navigation", () => ({
  redirect: (to: string) => {
    throw new Error(`redirect ${to}`);
  },
}));
vi.mock("next/headers", () => ({
  headers: async () => new Headers({ "x-forwarded-for": state.ip }),
  cookies: async () => ({
    get: (k: string) => (state.cookies.has(k) ? { value: state.cookies.get(k) } : undefined),
    set: (k: string, v: string) => state.cookies.set(k, v),
    delete: (k: string) => state.cookies.delete(k),
  }),
}));

const hasDb = Boolean(process.env.DATABASE_URL);

describe.skipIf(!hasDb)("senha e bloqueio", async () => {
  vi.stubEnv("AUTH_SECRET", process.env.AUTH_SECRET ?? "chave-de-teste-com-tamanho-suficiente");
  const { db, schema } = await import("@/db");
  const { eq, inArray, like } = await import("drizzle-orm");
  const { hashPassword, createSession, verifyPassword } = await import("@/server/auth");
  const { loginAction, recoverPasswordAction } = await import("@/app/(auth)/actions");
  const { resetMemberPassword, unlockMember, updateMember } = await import("@/app/(app)/equipe/actions");
  const { createRecoveryCode } = await import("@/app/(app)/conta/actions");
  const { lockedPeople } = await import("@/server/rate-limit");
  const { listAccessEvents } = await import("@/server/access-events");
  const run = randomUUID();
  const companyId = randomUUID();
  const otherCompany = randomUUID();
  const PASSWORD = "vitrine-4826";
  const u = schema.users;
  type Row = typeof u.$inferSelect;
  const people: Record<string, Row> = {};
  let hash = "";
  let nextIp = 1;

  const form = (values: Record<string, string>) => {
    const f = new FormData();
    for (const [k, v] of Object.entries(values)) f.set(k, v);
    return f;
  };
  const login = (who: Row, password: string) => loginAction({}, form({ email: who.email, password })).catch((e: Error) => ({ message: e.message }));
  const fail = async (who: Row, times: number) => {
    for (let i = 0; i < times; i++) await login(who, "errada-0000");
  };
  const newPlace = () => {
    state.cookies.clear();
    state.ip = `10.${process.pid % 250}.${Math.floor(Math.random() * 250)}.${nextIp++}`;
    ips.push(state.ip);
  };
  const ips: string[] = [];
  const actAs = async (who: Row) => {
    newPlace();
    const [row] = await db.select().from(u).where(eq(u.id, who.id));
    await createSession(row);
  };
  const minutes = async (who: Row) => (await lockedPeople([who])).get(who.id) ?? 0;

  beforeAll(async () => {
    hash = await hashPassword(PASSWORD);
    await db.insert(schema.companies).values([
      { id: companyId, name: "Empório Azul" },
      { id: otherCompany, name: "Outra" },
    ]);
  });

  beforeEach(async () => {
    await db.delete(u).where(inArray(u.companyId, [companyId, otherCompany]));
    const add = async (key: string, role: "owner" | "admin" | "staff", company = companyId) => {
      const [row] = await db
        .insert(u)
        // "_" vale em e-mail e não pode virar curinga na busca.
        .values({ companyId: company, name: key, email: `${key}_${randomUUID()}-${run}@teste.com`, passwordHash: hash, role })
        .returning();
      people[key] = row;
    };
    await add("dona", "owner");
    await add("gina", "admin");
    await add("caio", "staff");
    await add("intruso", "owner", otherCompany);
    newPlace();
  });

  afterAll(async () => {
    await db.delete(schema.companies).where(inArray(schema.companies.id, [companyId, otherCompany]));
    await db.delete(schema.loginAttempts).where(like(schema.loginAttempts.key, `%${run}%`));
    for (const ip of ips) await db.delete(schema.loginAttempts).where(inArray(schema.loginAttempts.key, [`ip:${ip}`, `recuperar:${ip}`]));
    vi.unstubAllEnvs();
  });

  it("5 erros bloqueiam; o administrador desbloqueia e a pessoa entra na hora", async () => {
    const place = { ip: state.ip };
    await fail(people.caio, 4);
    expect(await minutes(people.caio)).toBe(0);
    await fail(people.caio, 1);
    expect(await minutes(people.caio)).toBeGreaterThan(0);
    expect(await minutes(people.gina)).toBe(0);
    expect((await login(people.caio, PASSWORD)).message).toMatch(/Muitas tentativas/);

    await actAs(people.gina);
    expect((await unlockMember(people.caio.id)).ok).toBe(true);
    expect(await minutes(people.caio)).toBe(0);
    expect(await listAccessEvents(companyId, people.caio.id)).toMatchObject([{ label: "Desbloqueio", actor: "gina" }]);
    state.cookies.clear();
    state.ip = place.ip;
    expect((await login(people.caio, PASSWORD)).message).toBe("redirect /painel");
  });

  it("funcionário, outra empresa e gerente sobre o dono não desbloqueiam nem restauram", async () => {
    await fail(people.dona, 5);
    const reset = (id: string) => resetMemberPassword(id, {}, form({ password: "provisoria-11" }));
    await actAs(people.caio);
    await expect(unlockMember(people.dona.id)).rejects.toThrow("redirect /painel");
    await expect(reset(people.dona.id)).rejects.toThrow("redirect /painel");
    await actAs(people.intruso);
    expect((await unlockMember(people.dona.id)).message).toMatch(/não encontrada/);
    expect((await reset(people.dona.id)).message).toMatch(/não encontrada/);
    await actAs(people.gina);
    expect((await unlockMember(people.dona.id)).message).toMatch(/Só um administrador/);
    expect((await reset(people.dona.id)).message).toMatch(/Só um administrador/);
    expect((await reset(people.gina.id)).message).toMatch(/Minha conta/);
    expect(await minutes(people.dona)).toBeGreaterThan(0);
    const [dona] = await db.select().from(u).where(eq(u.id, people.dona.id));
    expect(dona.passwordHash).toBe(hash);
  });

  it("restaurar a senha desbloqueia, derruba a sessão e exige senha nova", async () => {
    await fail(people.caio, 5);
    await actAs(people.dona);
    expect((await resetMemberPassword(people.caio.id, {}, form({ password: "emporio-7788" }))).errors?.password).toMatch(/nome da empresa/);
    expect((await resetMemberPassword(people.caio.id, {}, form({ password: "provisoria-11" }))).ok).toBe(true);
    const [caio] = await db.select().from(u).where(eq(u.id, people.caio.id));
    expect(caio).toMatchObject({ mustChangePassword: true, sessionVersion: people.caio.sessionVersion + 1 });
    newPlace();
    expect((await login(people.caio, "provisoria-11")).message).toBe("redirect /trocar-senha");
  });

  it("ataque de fora não tranca a dona no aparelho em que ela já entrou", async () => {
    expect((await login(people.dona, PASSWORD)).message).toBe("redirect /painel");
    const known = new Map(state.cookies);
    for (let i = 0; i < 3; i++) {
      newPlace();
      await fail(people.dona, 5);
    }
    newPlace();
    expect((await login(people.dona, PASSWORD)).message).toMatch(/Muitas tentativas/);
    state.cookies = known;
    expect((await login(people.dona, PASSWORD)).message).toBe("redirect /painel");

    // O aparelho conhecido também tem limite, só para aquela pessoa.
    await fail(people.dona, 5);
    expect((await login(people.dona, PASSWORD)).message).toMatch(/Muitas tentativas/);
    expect((await login(people.gina, PASSWORD)).message).toBe("redirect /painel");
    // Mudou a versão da sessão: o aparelho deixa de ser reconhecido.
    await db.update(u).set({ sessionVersion: 9 }).where(eq(u.id, people.gina.id));
    await fail(people.gina, 1);
    const keys = await db.select({ key: schema.loginAttempts.key }).from(schema.loginAttempts).where(like(schema.loginAttempts.key, `email:gina%${run}%`));
    expect(keys).toHaveLength(1);
  });

  it("código de recuperação: só o dono, com a senha, uma vez, mesmo bloqueado", async () => {
    await actAs(people.gina);
    expect((await createRecoveryCode({}, form({ recoveryPassword: PASSWORD }))).code).toBeUndefined();
    await actAs(people.dona);
    expect((await createRecoveryCode({}, form({ recoveryPassword: "errada-0000" }))).code).toBeUndefined();
    const code = (await createRecoveryCode({}, form({ recoveryPassword: PASSWORD }))).code!;
    const [saved] = await db.select().from(u).where(eq(u.id, people.dona.id));
    expect(JSON.stringify(saved)).not.toContain(code);

    newPlace();
    await fail(people.dona, 5);
    const recover = (email: string, c: string, password = "girassol-5937") =>
      recoverPasswordAction({}, form({ email, code: c, password, confirm: password })).catch((e: Error) => ({ message: e.message, errors: undefined }));
    expect((await recover(people.dona.email, "AAAA-BBBB")).message).toBe("E-mail ou código incorreto");
    expect((await recover(people.gina.email, code)).message).toBe("E-mail ou código incorreto");
    // Senha recusada pela política não gasta o código.
    expect((await recover(people.dona.email, code, "emporio-7788")).errors?.password).toMatch(/nome da empresa/);
    const results = await Promise.all([recover(people.dona.email, code, "girassol-5937"), recover(people.dona.email, code, "margarida-6148")]);
    expect(results.filter((r) => r.message === "redirect /login?recuperada=1")).toHaveLength(1);
    expect((await recover(people.dona.email, code)).message).toBe("E-mail ou código incorreto");

    const [dona] = await db.select().from(u).where(eq(u.id, people.dona.id));
    expect(dona).toMatchObject({ recoveryCodeHash: null, sessionVersion: people.dona.sessionVersion + 1 });
    expect(await verifyPassword(PASSWORD, dona.passwordHash)).toBe(false);
    expect(await minutes(people.dona)).toBe(0);
  });

  it("restaurar a senha ou mudar o acesso cancela o código que já existia", async () => {
    // Quem invadiu a conta pode ter gerado um código: ele não pode sobreviver à restauração.
    const giveCode = () => db.update(u).set({ recoveryCodeHash: "codigo-antigo" }).where(eq(u.id, people.dona.id));
    const current = async () => (await db.select().from(u).where(eq(u.id, people.dona.id)))[0].recoveryCodeHash;
    const [socia] = await db
      .insert(u)
      .values({ companyId, name: "socia", email: `socia-${run}@teste.com`, passwordHash: hash, role: "owner" })
      .returning();
    await actAs(socia);

    await giveCode();
    const save = (fn: string) => updateMember(people.dona.id, {}, form({ name: "dona", function: fn, permissions: "vender", active: "on" }));
    expect((await save("owner")).ok).toBe(true);
    expect(await current()).toBe("codigo-antigo");
    expect((await save("none")).ok).toBe(true);
    expect(await current()).toBeNull();

    await giveCode();
    expect((await resetMemberPassword(people.dona.id, {}, form({ password: "provisoria-11" }))).ok).toBe(true);
    expect(await current()).toBeNull();

    await giveCode();
    execFileSync("node", ["scripts/restaurar-senha.mjs", people.dona.email], { stdio: "pipe" });
    expect(await current()).toBeNull();
  });

  it("adivinhar o código tem limite por endereço", async () => {
    const tries = [];
    for (let i = 0; i < 11; i++) {
      tries.push(await recoverPasswordAction({}, form({ email: people.dona.email, code: `X${i}`, password: "girassol-5937", confirm: "girassol-5937" })));
    }
    expect(tries[9].message).toBe("E-mail ou código incorreto");
    expect(tries[10].message).toMatch(/Muitas tentativas/);
  });

  it("comando do servidor restaura, desbloqueia e registra", async () => {
    await fail(people.dona, 5);
    const out = execFileSync("node", ["scripts/restaurar-senha.mjs", people.dona.email], { encoding: "utf8" });
    const password = out.match(/: (\S+-\d{4})/)![1];
    expect(await minutes(people.dona)).toBe(0);
    newPlace();
    expect((await login(people.dona, password)).message).toBe("redirect /trocar-senha");
    expect(await listAccessEvents(companyId, people.dona.id)).toMatchObject([{ label: "Senha restaurada pelo servidor", actor: null }]);
    expect(() => execFileSync("node", ["scripts/restaurar-senha.mjs", "ninguem@teste.com"], { stdio: "pipe" })).toThrow();
  });
});
