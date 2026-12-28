import { describe, expect, it } from "vitest";
import { customerSchema, productSchema, serviceSchema, signupSchema } from "@/lib/validators";

describe("cliente", () => {
  it("normaliza campos vazios para null", () => {
    const r = customerSchema.parse({ name: "Maria", document: "", email: "", phone: "(11) 99999-0000" });
    expect(r).toMatchObject({ name: "Maria", document: null, email: null, phone: "11999990000", active: false });
  });
  it("rejeita CPF inválido e e-mail inválido", () => {
    const r = customerSchema.safeParse({ name: "Maria", document: "123", email: "x" });
    expect(r.success).toBe(false);
    const paths = r.error!.issues.map((i) => i.path[0]);
    expect(paths).toContain("document");
    expect(paths).toContain("email");
  });
});

describe("produto", () => {
  it("converte preço e estoque", () => {
    const r = productSchema.parse({ name: "Pão francês", unit: "kg", price: "18,90", cost: "", stockQty: "2,5", minStock: "", ncm: "19059090", active: "on" });
    expect(r).toMatchObject({ unit: "KG", price: 1890, cost: 0, stockQty: "2.500", minStock: "0.000", ncm: "19059090", active: true });
  });
  it("rejeita NCM inválido", () => {
    expect(productSchema.safeParse({ name: "Bolo", unit: "UN", ncm: "123" }).success).toBe(false);
  });
});

describe("serviço", () => {
  it("valida duração", () => {
    expect(serviceSchema.parse({ name: "Corte", price: "45", durationMin: "30" })).toMatchObject({ price: 4500, durationMin: 30 });
    expect(serviceSchema.safeParse({ name: "Corte", durationMin: "-1" }).success).toBe(false);
  });
});

describe("cadastro", () => {
  it("normaliza e-mail", () => {
    const r = signupSchema.parse({ companyName: "Padaria X", segment: "padaria", name: "Ana", email: " ANA@X.COM ", password: "balcao-7421" });
    expect(r.email).toBe("ana@x.com");
  });
});
