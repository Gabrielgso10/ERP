import { describe, expect, it } from "vitest";
import {
  accessLabel,
  can,
  canSeeAllProducts,
  canManageFunction,
  canManageMember,
  covers,
  effectivePermissions,
  differsFromFunction,
  LEGACY_STAFF_PERMISSIONS,
  normalizePermissions,
  passwordProblem,
  PERMISSIONS,
  togglePermission,
  validateMemberChange,
  type TeamMember,
} from "@/lib/permissions";
import { navFor } from "@/lib/config";
import { lockedFor } from "@/lib/rate-limit";

const owner = { id: "o1", role: "owner" as const, active: true };
const owner2 = { id: "o2", role: "owner" as const, active: true };
const legacyAdmin = { id: "a1", role: "admin" as const, active: true };
const person = (id: string, permissions: string[] | null) => ({ id, role: "staff" as const, permissions, active: true });
const cashier = person("s1", ["vender", "caixa"]);
const lead = person("s2", ["vender", "caixa", "equipe"]);
const team: TeamMember[] = [owner, legacyAdmin, cashier, lead];
const staffWith = (...permissions: string[]) => ({ role: "staff" as const, permissions, active: true });

describe("quem mexe na equipe", () => {
  it("só o administrador e quem tem o acesso à equipe", () => {
    expect(canManageMember(owner, legacyAdmin)).toBeNull();
    expect(canManageMember(lead, cashier)).toBeNull();
    expect(canManageMember(cashier, lead)).toMatch(/não permite/);
  });
  it("ninguém mexe em quem tem mais acesso: restaurar a senha daria esses acessos", () => {
    expect(canManageMember(lead, owner)).toMatch(/administrador/);
    expect(canManageMember(lead, legacyAdmin)).toMatch(/que você não tem/);
    expect(canManageMember(lead, person("s3", ["financeiro"]))).toMatch(/que você não tem/);
    // Sem lista = acesso antigo, que inclui o que a pessoa não tem.
    expect(canManageMember(lead, person("s4", null))).toMatch(/que você não tem/);
  });
  it("ninguém concede o que não tem nem cria administrador sem ser um", () => {
    expect(validateMemberChange(lead, team, cashier, staffWith("vender", "faturamento"))).toMatch(/também tem/);
    expect(validateMemberChange(lead, team, cashier, { role: "admin", active: true })).toMatch(/também tem/);
    expect(validateMemberChange(lead, team, cashier, { role: "owner", active: true })).toMatch(/Só um administrador/);
    expect(validateMemberChange(legacyAdmin, team, cashier, { role: "owner", active: true })).toMatch(/Só um administrador/);
    expect(validateMemberChange(lead, team, cashier, staffWith("vender"))).toBeNull();
  });
  it("ninguém se desativa nem muda o próprio acesso", () => {
    expect(validateMemberChange(owner, [...team, owner2], owner, { role: "owner", active: false })).toMatch(/próprio/);
    expect(validateMemberChange(lead, team, lead, staffWith("equipe"))).toMatch(/próprio/);
  });
  it("empresa nunca fica sem administrador ativo", () => {
    expect(validateMemberChange(owner2, [owner, owner2], owner, staffWith("vender"))).toBeNull();
    // Sessão que ainda não soube que perdeu o papel: o último administrador não cai.
    expect(validateMemberChange(owner2, [owner], owner, staffWith("vender"))).toMatch(/pelo menos um/);
  });
  it("função: não altera a própria nem uma com mais acessos", () => {
    const fn = (id: string, ...permissions: Parameters<typeof covers>[1]) => ({ id, name: id, permissions: [...permissions] });
    const actor = { ...lead, functionId: "minha" };
    expect(canManageFunction(actor, fn("balcao", "vender"))).toBeNull();
    expect(canManageFunction(actor, fn("minha", "vender"))).toMatch(/própria função/);
    expect(canManageFunction(actor, fn("escritorio", "financeiro"))).toMatch(/que você não tem/);
    expect(canManageFunction(cashier, fn("balcao", "vender"))).toMatch(/não permite/);
    expect(canManageFunction(owner, fn("escritorio", "financeiro"))).toBeNull();
  });
  it("senha com letras e números", () => {
    expect(passwordProblem("curta1")).toMatch(/8/);
    expect(passwordProblem("somenteletras")).toMatch(/letras e números/);
    expect(passwordProblem("balcao-7421")).toBeNull();
  });
});

describe("acessos por pessoa", () => {
  const staff = (...permissions: string[]) => ({ role: "staff" as const, permissions });
  const menu = (who: Parameters<typeof navFor>[1]) => navFor({ segment: "padaria" }, who).map((i) => i.href);
  const cashierAccess = staff("vender", "caixa", "consulta");
  const stockAccess = staff("consulta", "produtos", "estoque");

  it("administrador e o antigo gerente podem tudo, mesmo com lista gravada", () => {
    for (const role of ["owner", "admin"] as const) {
      expect(PERMISSIONS.every((p) => can({ role, permissions: [] }, p.key))).toBe(true);
      expect(effectivePermissions({ role, permissions: [] })).toHaveLength(PERMISSIONS.length);
    }
  });
  it("quem só vende e consulta não vê faturamento, estoque nem cadastros", () => {
    expect(menu(cashierAccess)).toEqual(["/painel", "/pdv", "/vendas", "/caixa", "/produtos"]);
    expect(can(cashierAccess, "faturamento")).toBe(false);
  });
  it("quem cuida do estoque não vende nem vê custos", () => {
    expect(menu(stockAccess)).toEqual(["/painel", "/produtos", "/estoque"]);
    expect(can(stockAccess, "custos")).toBe(false);
  });
  it("equipe e configurações entram no menu só com o acesso de cada uma", () => {
    expect(menu(staff("equipe"))).toEqual(["/painel", "/equipe"]);
    expect(menu(staff("configuracoes"))).toEqual(["/painel", "/configuracoes"]);
  });
  it("quem já existia (sem lista) mantém exatamente o acesso antigo; lista vazia não libera nada", () => {
    const old = { role: "staff" as const, permissions: null };
    expect(PERMISSIONS.map((p) => p.key).filter((k) => can(old, k)).sort()).toEqual(
      ["vender", "caixa", "faturamento", "clientes", "agenda", "consulta", "producao"].sort(),
    );
    expect(effectivePermissions(old)).toEqual(normalizePermissions(LEGACY_STAFF_PERMISSIONS));
    expect(PERMISSIONS.some((p) => can({ role: "staff", permissions: [] }, p.key))).toBe(false);
  });
  it("só quem consulta preços fica sem os insumos; o acesso antigo não muda", () => {
    expect(canSeeAllProducts(cashierAccess)).toBe(false);
    expect(canSeeAllProducts(stockAccess)).toBe(true);
    expect(canSeeAllProducts({ role: "staff", permissions: null })).toBe(true);
    expect(canSeeAllProducts({ role: "admin" })).toBe(true);
  });
  it("descarta permissão inventada e completa dependências", () => {
    expect(normalizePermissions(["compras", "owner"])).toEqual(["consulta", "custos", "compras"]);
    expect(can(staff("equipe"), "consulta")).toBe(false);
  });
  it("a lista completa já inclui tudo do que cada acesso depende", () => {
    for (const p of PERMISSIONS) {
      const list = normalizePermissions([p.key]);
      expect(normalizePermissions(list), p.key).toEqual(list);
    }
  });
  it("desmarcar tira quem dependia", () => {
    expect(togglePermission(["faturamento", "relatorios", "vender"], "faturamento", false)).toEqual(["vender"]);
    expect(togglePermission(["faturamento", "notas", "cancelar_notas"], "faturamento", false)).toEqual([]);
    expect(togglePermission([], "estoque", true)).toEqual(["consulta", "estoque"]);
  });
  it("rótulo mostra a função da empresa e o ajuste individual", () => {
    expect(accessLabel({ role: "owner" })).toBe("Administrador");
    expect(accessLabel({ role: "staff", functionName: "Balconista" })).toBe("Balconista");
    expect(accessLabel({ role: "staff" })).toBe("Sem função");
    expect(accessLabel({ role: "admin" })).toBe("Todos os acessos");
    expect(differsFromFunction({ ...staff("vender"), functionPermissions: ["vender"] })).toBe(false);
    expect(differsFromFunction({ ...staff("vender", "caixa"), functionPermissions: ["vender"] })).toBe(true);
    expect(differsFromFunction({ ...staff("vender"), functionPermissions: null })).toBe(false);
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
