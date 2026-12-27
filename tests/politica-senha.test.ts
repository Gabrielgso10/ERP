import { describe, expect, it } from "vitest";
import { passwordProblem } from "@/lib/permissions";
import { newRecoveryCode, recoveryCodeHash } from "@/lib/recovery";

describe("política de senha", () => {
  const owner = { name: "João da Conceição", email: "jc.pereira@exemplo.com", company: "Padaria Estrela" };

  it("recusa nome, e-mail e empresa, com ou sem acento, maiúscula ou separador", () => {
    for (const p of ["joao-7421x", "Conceição7421", "xPEREIRA88", "estre-la7421"]) {
      expect(passwordProblem(p, owner), p).toMatch(/Não use nome/);
    }
  });

  it("aceita o que só parece: pedaço curto do nome ou senha sem dado da pessoa", () => {
    for (const p of ["dado-verde-31", "balcao-7421"]) expect(passwordProblem(p, owner), p).toBeNull();
    // Sem saber de quem é, vale só a regra geral.
    expect(passwordProblem("joao-7421x")).toBeNull();
  });
});

describe("código de recuperação", () => {
  it("é longo, não repete e confere mesmo digitado de outro jeito", () => {
    const codes = new Set(Array.from({ length: 200 }, newRecoveryCode));
    expect(codes.size).toBe(200);
    const [code] = codes;
    expect(code).toMatch(/^([2-9A-HJKMNP-TV-Z]{4}-){6}[2-9A-HJKMNP-TV-Z]{4}$/);
    expect(recoveryCodeHash(code.toLowerCase().replaceAll("-", " "))).toBe(recoveryCodeHash(code));
    expect(recoveryCodeHash(code)).not.toContain(code);
  });
});
