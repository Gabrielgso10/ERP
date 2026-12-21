import { describe, expect, it } from "vitest";
import { canManageMember, isManager, passwordProblem, validateMemberChange, type TeamMember } from "@/lib/permissions";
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
    expect(passwordProblem("senha1234")).toBeNull();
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
