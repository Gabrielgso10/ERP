import { describe, expect, it } from "vitest";
import { bpsToInput, commissionCents, parsePercentToBps, totalCommissionCents } from "@/lib/commission";
import { onboardingPending, onboardingSteps, type OnboardingInput } from "@/lib/onboarding";

describe("comissão", () => {
  it("lê percentuais com vírgula ou ponto", () => {
    expect(parsePercentToBps("40")).toBe(4000);
    expect(parsePercentToBps("37,5")).toBe(3750);
    expect(parsePercentToBps("12.25%")).toBe(1225);
    expect(parsePercentToBps("")).toBe(0);
    expect(parsePercentToBps(undefined)).toBe(0);
  });
  it("recusa valores fora de 0 a 100 ou inválidos", () => {
    expect(parsePercentToBps("101")).toBeNull();
    expect(parsePercentToBps("-5")).toBeNull();
    expect(parsePercentToBps("abc")).toBeNull();
    expect(parsePercentToBps("1,234")).toBeNull();
  });
  it("mostra no formulário como o dono digitou", () => {
    expect(bpsToInput(3750)).toBe("37,5");
    expect(bpsToInput(4000)).toBe("40");
    expect(bpsToInput(0)).toBe("");
  });
  it("calcula sobre os serviços e arredonda ao centavo", () => {
    expect(commissionCents(10000, 4000)).toBe(4000);
    expect(commissionCents(3333, 3750)).toBe(1250);
    expect(commissionCents(5000, 0)).toBe(0);
  });
  it("soma serviços e produtos com percentuais próprios", () => {
    expect(totalCommissionCents(10000, 4000, 5000, 1000)).toBe(4500);
    expect(totalCommissionCents(10000, 4000, 5000, 0)).toBe(4000);
  });
});

describe("primeiros passos", () => {
  const terms = { produtos: "Produtos", servicos: "Serviços", profissionais: "Profissionais" };
  const base: OnboardingInput = {
    modules: { produtos: true, servicos: true, agenda: true },
    products: 0,
    services: 0,
    professionals: 0,
    professionalsWithHours: 0,
    users: 1,
    sales: 0,
    fiscalConfigured: false,
    hasLogo: false,
  };

  it("lista só os passos dos módulos ligados", () => {
    const padaria = onboardingSteps({ ...base, modules: { produtos: true, servicos: false, agenda: false } }, terms);
    expect(padaria.map((s) => s.key)).toEqual(["produtos", "equipe", "venda", "logo", "fiscal"]);
    expect(onboardingSteps(base, terms).map((s) => s.key)).toContain("profissionais");
  });

  it("profissional sem expediente não conta como feito", () => {
    const steps = onboardingSteps({ ...base, professionals: 1, professionalsWithHours: 0 }, terms);
    expect(steps.find((s) => s.key === "profissionais")?.done).toBe(false);
  });

  it("some quando os obrigatórios estão feitos, mesmo sem equipe e sem nota", () => {
    const steps = onboardingSteps({ ...base, products: 3, services: 2, professionals: 1, professionalsWithHours: 1, sales: 1 }, terms);
    expect(onboardingPending(steps)).toBe(false);
    expect(onboardingPending(onboardingSteps(base, terms))).toBe(true);
  });
});
