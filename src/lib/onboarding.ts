/** Primeiros passos do dono/gerente no painel. Função pura para dar para testar. */
export type OnboardingInput = {
  modules: { produtos: boolean; servicos: boolean; agenda: boolean };
  products: number;
  services: number;
  professionals: number;
  professionalsWithHours: number;
  users: number;
  sales: number;
  fiscalConfigured: boolean;
  hasLogo: boolean;
};

export type OnboardingStep = { key: string; label: string; href: string; done: boolean; optional?: boolean };

export function onboardingSteps(i: OnboardingInput, terms: { produtos: string; servicos: string; profissionais: string }): OnboardingStep[] {
  const steps: OnboardingStep[] = [];
  if (i.modules.produtos) steps.push({ key: "produtos", label: `Cadastrar ${terms.produtos.toLowerCase()}`, href: "/produtos/novo", done: i.products > 0 });
  if (i.modules.servicos) steps.push({ key: "servicos", label: `Cadastrar ${terms.servicos.toLowerCase()}`, href: "/servicos/novo", done: i.services > 0 });
  if (i.modules.agenda)
    steps.push({
      key: "profissionais",
      label: `Cadastrar ${terms.profissionais.toLowerCase()} e o horário de trabalho`,
      href: "/profissionais",
      done: i.professionals > 0 && i.professionalsWithHours > 0,
    });
  steps.push({ key: "equipe", label: "Dar acesso à equipe", href: "/equipe/novo", done: i.users > 1, optional: true });
  steps.push({ key: "venda", label: "Abrir o caixa e fazer a primeira venda", href: "/caixa", done: i.sales > 0 });
  steps.push({ key: "logo", label: "Colocar a logo e as cores da empresa", href: "/configuracoes#aparencia", done: i.hasLogo, optional: true });
  steps.push({ key: "fiscal", label: "Configurar a nota fiscal", href: "/configuracoes/fiscal", done: i.fiscalConfigured, optional: true });
  return steps;
}

/** O guia some quando todos os passos obrigatórios estão feitos. */
export function onboardingPending(steps: OnboardingStep[]): boolean {
  return steps.some((s) => !s.done && !s.optional);
}
