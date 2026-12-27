import { describe, expect, it } from "vitest";
import { navFor } from "@/lib/config";
import {
  companyModules,
  companyTerms,
  hasModule,
  normalizeModules,
  SEGMENT_PROFILES,
  SEGMENT_VALUES,
  termOverrides,
} from "@/lib/segments";

describe("módulos", () => {
  it("padrão por segmento: agenda só em salão e barbearia", () => {
    expect(hasModule({ segment: "padaria" }, "agenda")).toBe(false);
    expect(hasModule({ segment: "salao" }, "agenda")).toBe(true);
    expect(hasModule({ segment: "barbearia" }, "agenda")).toBe(true);
    expect(hasModule({ segment: "padaria" }, "produtos")).toBe(true);
  });
  it("lista gravada vence o padrão do segmento", () => {
    expect(companyModules({ segment: "padaria", modules: ["produtos"] })).toEqual(["produtos"]);
    expect(hasModule({ segment: "salao", modules: ["servicos"] }, "agenda")).toBe(false);
  });
  it("agenda liga serviços junto e chave desconhecida é ignorada", () => {
    expect(normalizeModules(["agenda", "xyz"])).toEqual(["servicos", "agenda"]);
  });
  it("todo perfil tem módulos válidos e categorias", () => {
    for (const s of SEGMENT_VALUES) {
      const p = SEGMENT_PROFILES[s];
      expect([...normalizeModules(p.modules)].sort()).toEqual([...p.modules].sort());
      expect(p.categories.pagar.length).toBeGreaterThan(0);
      for (const prod of p.sample.products) expect(p.categories.produto).toContain(prod.category);
      for (const serv of p.sample.services) expect(p.categories.servico).toContain(serv.category);
      if (p.sample.professionals.length) expect(p.modules).toContain("agenda");
    }
  });
});

describe("termos", () => {
  it("barbearia chama profissional de barbeiro", () => {
    expect(companyTerms({ segment: "barbearia" }).profissionais).toBe("Barbeiros");
    expect(companyTerms({ segment: "salao" }).profissional).toBe("Profissional");
  });
  it("troca da empresa vence o segmento", () => {
    expect(companyTerms({ segment: "salao", terms: { profissional: "Cabeleireira", cliente: "  " } })).toMatchObject({
      profissional: "Cabeleireira",
      cliente: "Cliente",
    });
  });
  it("só guarda o que difere do padrão", () => {
    expect(termOverrides("barbearia", { profissional: "Barbeiro", cliente: "Freguês" })).toEqual({ cliente: "Freguês" });
    expect(termOverrides("barbearia", { profissional: "Barbeiro" })).toBeNull();
  });
});

describe("menu", () => {
  const hrefs = (items: { href: string }[]) => items.map((i) => i.href);
  it("padaria sem agenda; salão com agenda primeiro", () => {
    expect(hrefs(navFor({ segment: "padaria" }))).not.toContain("/agenda");
    expect(hrefs(navFor({ segment: "salao" })).slice(0, 2)).toEqual(["/painel", "/agenda"]);
  });
  it("funcionário não vê financeiro, relatórios nem configurações", () => {
    const staff = hrefs(navFor({ segment: "salao" }, { role: "staff" }));
    expect(staff).not.toContain("/financeiro");
    expect(staff).not.toContain("/configuracoes");
    expect(hrefs(navFor({ segment: "salao" }, { role: "owner" }))).toContain("/configuracoes");
  });
  it("módulo desligado some do menu e o termo aparece no menu", () => {
    const nav = navFor({ segment: "barbearia", modules: ["servicos", "agenda"], terms: { agenda: "Horários" } });
    expect(hrefs(nav)).not.toContain("/produtos");
    expect(hrefs(nav)).not.toContain("/financeiro");
    expect(nav.find((i) => i.href === "/agenda")?.label).toBe("Horários");
    expect(nav.find((i) => i.href === "/profissionais")?.label).toBe("Barbeiros");
  });
  it("compras e estoque só para dono/admin; produção some sem o módulo", () => {
    const owner = hrefs(navFor({ segment: "padaria" }));
    expect(owner).toEqual(expect.arrayContaining(["/estoque", "/compras", "/fornecedores", "/producao"]));
    const staff = hrefs(navFor({ segment: "padaria" }, { role: "staff" }));
    expect(staff).toContain("/producao");
    expect(staff).not.toContain("/compras");
    expect(staff).not.toContain("/estoque");
    expect(hrefs(navFor({ segment: "salao" }))).not.toContain("/producao");
    expect(hrefs(navFor({ segment: "comercio", modules: ["produtos"] }))).not.toContain("/compras");
  });
  it("compras e produção ligam produtos junto", () => {
    expect(normalizeModules(["producao", "compras"])).toEqual(["produtos", "compras", "producao"]);
  });
});
