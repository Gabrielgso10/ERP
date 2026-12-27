import { describe, expect, it } from "vitest";
import {
  accessLabel,
  can,
  canSeeAllProducts,
  canManageMember,
  isManager,
  LEGACY_STAFF_PERMISSIONS,
  normalizePermissions,
  passwordProblem,
  PERMISSIONS,
  PROFILES,
  togglePermission,
  validateMemberChange,
  type TeamMember,
} from "@/lib/permissions";
import { navFor } from "@/lib/config";
import { lockedFor } from "@/lib/rate-limit";

const owner = { id: "o1", role: "owner" as const, active: true };
const owner2 = { id: "o2", role: "owner" as const, active: true };
const admin = { id: "a1", role: "admin" as const, active: true };
const staff = { id: "s1", role: "staff" as const, active: true };
const team: TeamMember[] = [owner, admin, staff];

describe("permissões da equipe", () => {
  it("só dono e gerente gerenciam", () => {
    expect(isManager("owner")).toBe(true);
    expect(isManager("admin")).toBe(true);
    expect(isManager("staff")).toBe(false);
    expect(canManageMember(staff, admin)).toMatch(/dono ou gerente/);
  });
  it("gerente não mexe em dono nem cria dono", () => {
    expect(canManageMember(admin, owner)).toMatch(/dono/);
    expect(validateMemberChange(admin, team, staff, { role: "owner", active: true })).toMatch(/dono/);
    expect(validateMemberChange(admin, team, staff, { role: "admin", active: true })).toBeNull();
  });
  it("ninguém se desativa nem muda o próprio papel", () => {
    expect(validateMemberChange(owner, [...team, owner2], owner, { role: "owner", active: false })).toMatch(/próprio/);
    expect(validateMemberChange(admin, team, admin, { role: "staff", active: true })).toMatch(/próprio/);
  });
  it("empresa nunca fica sem dono ativo", () => {
    expect(validateMemberChange(owner2, [owner, owner2], owner, { role: "admin", active: true })).toBeNull();
    expect(validateMemberChange(owner2, [{ ...owner, active: false }, owner2], owner2, { role: "owner", active: false })).toMatch(
      /próprio/,
    );
    expect(validateMemberChange(owner, [owner, { ...owner2, active: false }], owner2, { role: "admin", active: false })).toBeNull();
  });
  it("senha com letras e números", () => {
    expect(passwordProblem("curta1")).toMatch(/8/);
    expect(passwordProblem("somenteletras")).toMatch(/letras e números/);
    expect(passwordProblem("balcao-7421")).toBeNull();
  });
});

describe("acessos por pessoa", () => {
  const preset = (key: string) => ({ role: "staff" as const, permissions: PROFILES.find((p) => p.key === key)!.permissions });
  const menu = (who: Parameters<typeof navFor>[1]) => navFor({ segment: "padaria" }, who).map((i) => i.href);

  it("dono e gerente podem tudo, mesmo com lista gravada", () => {
    for (const role of ["owner", "admin"] as const) {
      expect(PERMISSIONS.every((p) => can({ role, permissions: [] }, p.key))).toBe(true);
    }
  });
  it("caixa vende e consulta, sem faturamento, estoque nem cadastros", () => {
    expect(menu(preset("caixa"))).toEqual(["/painel", "/pdv", "/vendas", "/caixa", "/produtos"]);
    expect(can(preset("caixa"), "faturamento")).toBe(false);
  });
  it("estoquista cadastra e controla estoque, sem vender nem ver custos", () => {
    expect(menu(preset("estoquista"))).toEqual(["/painel", "/produtos", "/estoque"]);
    expect(can(preset("estoquista"), "custos")).toBe(false);
  });
  it("quem já existia (sem lista) mantém o acesso antigo; lista vazia não libera nada", () => {
    const old = { role: "staff" as const, permissions: null };
    expect(PERMISSIONS.map((p) => p.key).filter((k) => can(old, k))).toEqual(normalizePermissions(LEGACY_STAFF_PERMISSIONS));
    expect(accessLabel(old)).toBe("Atendente");
    expect(PERMISSIONS.some((p) => can({ role: "staff", permissions: [] }, p.key))).toBe(false);
  });
  it("só quem consulta preços fica sem os insumos; o acesso antigo não muda", () => {
    expect(canSeeAllProducts(preset("caixa"))).toBe(false);
    expect(canSeeAllProducts(preset("estoquista"))).toBe(true);
    expect(canSeeAllProducts({ role: "staff", permissions: null })).toBe(true);
    expect(canSeeAllProducts({ role: "admin" })).toBe(true);
  });
  it("descarta permissão inventada e completa dependências", () => {
    expect(normalizePermissions(["compras", "equipe", "owner"])).toEqual(["consulta", "custos", "compras"]);
    expect(can({ role: "staff", permissions: ["equipe"] }, "consulta")).toBe(false);
  });
  it("desmarcar tira quem dependia", () => {
    expect(togglePermission(["faturamento", "relatorios", "vender"], "faturamento", false)).toEqual(["vender"]);
    expect(togglePermission([], "estoque", true)).toEqual(["consulta", "estoque"]);
  });
  it("tipos prontos já vêm completos e o rótulo reconhece a combinação", () => {
    for (const p of PROFILES) {
      expect(normalizePermissions(p.permissions)).toHaveLength(p.permissions.length);
      expect(accessLabel(preset(p.key))).toBe(p.label);
    }
    expect(accessLabel({ role: "staff", permissions: ["vender"] })).toBe("Personalizado");
  });
});

describe("bloqueio de login", () => {
  const now = new Date("2026-12-20T12:00:00Z");
  const ago = (min: number) => new Date(now.getTime() - min * 60_000);
  it("libera abaixo do limite", () => {
    expect(lockedFor([ago(1), ago(2)], 5, now)).toBe(0);
  });
  it("bloqueia no limite até a tentativa que estourou sair da janela", () => {
    const fails = [ago(1), ago(2), ago(3), ago(4), ago(10)];
    expect(lockedFor(fails, 5, now)).toBe(5);
  });
});
