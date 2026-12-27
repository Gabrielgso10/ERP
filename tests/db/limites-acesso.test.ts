/** Limites de tentativa: valem também para pedidos simultâneos e não deixam um estranho trancar o dono. */
import { afterAll, describe, expect, it, vi } from "vitest";
import { randomUUID } from "node:crypto";

vi.mock("server-only", () => ({}));

const hasDb = Boolean(process.env.DATABASE_URL);

describe.skipIf(!hasDb)("limites de tentativa", async () => {
  const { db, schema } = await import("@/db");
  const { like } = await import("drizzle-orm");
  const { loginSucceeded, reserveLogin, reservePasswordCheck, reserveSignup } = await import("@/server/rate-limit");
  const run = randomUUID();
  const email = (name: string) => `${name}-${run}@teste.com`;
  const ip = (name: string) => `${name}-${run}`;
  const minutes = (n: number) => new Date(Date.now() + n * 60_000);

  afterAll(async () => {
    await db.delete(schema.loginAttempts).where(like(schema.loginAttempts.key, `%${run}%`));
    vi.unstubAllEnvs();
  });

  it("20 tentativas ao mesmo tempo: no máximo 5 chegam a conferir a senha", async () => {
    const tries = await Promise.all(Array.from({ length: 20 }, () => reserveLogin(email("junto"), ip("junto"))));
    expect(tries.filter((t) => t.lockMinutes === 0).length).toBeLessThanOrEqual(5);
  });

  it("bloqueia na sexta, sem prolongar o prazo de quem insiste, e libera depois", async () => {
    const e = email("prazo");
    for (let i = 0; i < 5; i++) expect((await reserveLogin(e, ip("prazo"))).lockMinutes).toBe(0);
    expect((await reserveLogin(e, ip("prazo"))).lockMinutes).toBe(15);
    expect((await reserveLogin(e, ip("prazo"), minutes(10))).lockMinutes).toBeLessThanOrEqual(5);
    expect((await reserveLogin(e, ip("prazo"), minutes(16))).lockMinutes).toBe(0);
  });

  it("quem erra de outro endereço não tranca o dono, mas o total por e-mail tem limite", async () => {
    const e = email("dono");
    for (let i = 0; i < 6; i++) await reserveLogin(e, ip("estranho1"));
    const own = await reserveLogin(e, ip("loja"));
    expect(own.lockMinutes).toBe(0);
    await loginSucceeded(e, ip("loja"), own);
    for (const from of ["estranho2", "estranho3", "estranho4"]) for (let i = 0; i < 5; i++) await reserveLogin(e, ip(from));
    expect((await reserveLogin(e, ip("estranho5"))).lockMinutes).toBeGreaterThan(0);
  });

  it("acertar a senha zera os erros daquele aparelho", async () => {
    const e = email("acerto");
    for (let i = 0; i < 4; i++) await reserveLogin(e, ip("acerto"));
    await loginSucceeded(e, ip("acerto"), await reserveLogin(e, ip("acerto")));
    expect((await reserveLogin(e, ip("acerto"))).lockMinutes).toBe(0);
  });

  it("limita a conferência da senha atual e o cadastro de contas", async () => {
    for (let i = 0; i < 5; i++) expect((await reservePasswordCheck(run)).lockMinutes).toBe(0);
    expect((await reservePasswordCheck(run)).lockMinutes).toBeGreaterThan(0);
    vi.stubEnv("SIGNUP_LIMIT_PER_HOUR", "3");
    for (let i = 0; i < 3; i++) expect((await reserveSignup(ip("cadastro"))).lockMinutes).toBe(0);
    expect((await reserveSignup(ip("cadastro"))).lockMinutes).toBeGreaterThan(30);
  });
});
