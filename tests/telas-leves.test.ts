import { describe, expect, it } from "vitest";
import { packProducts, unpackProducts } from "@/app/(app)/pdv/pack";
import { pageCount, pageHref, pageNumber, pageWindow } from "@/lib/pagination";
import { filterOptions, normalizeText } from "@/lib/search";

describe("paginação", () => {
  it("aceita só número de página válido", () => {
    expect(pageNumber(undefined)).toBe(1);
    expect(pageNumber("3")).toBe(3);
    for (const bad of ["0", "-2", "1.5", "abc", "99999999999", "1;drop"]) expect(pageNumber(bad)).toBe(1);
  });

  it("calcula a janela e o total de páginas", () => {
    expect(pageWindow(1)).toEqual({ limit: 50, offset: 0 });
    expect(pageWindow(3, 20)).toEqual({ limit: 20, offset: 40 });
    expect([pageCount(0), pageCount(50), pageCount(51)]).toEqual([1, 1, 2]);
  });

  it("mantém os filtros no link e omite a página 1", () => {
    expect(pageHref("/produtos", { q: "pão & leite", pagina: "9", vazio: "" }, 2)).toBe("/produtos?q=p%C3%A3o+%26+leite&pagina=2");
    expect(pageHref("/produtos", {}, 1)).toBe("/produtos");
  });
});

describe("busca nos campos", () => {
  const options = ["Bolo de pão", "Pão francês", "Café", "PÃO de queijo"].map((name) => ({ name, searchName: normalizeText(name) }));

  it("ignora acento e maiúscula e mostra primeiro o que começa com o texto", () => {
    expect(filterOptions(options, " Pao", 10).map((o) => o.name)).toEqual(["Pão francês", "PÃO de queijo", "Bolo de pão"]);
  });

  it("respeita o limite e, sem texto, mostra o começo da lista", () => {
    expect(filterOptions(options, "pao", 1).map((o) => o.name)).toEqual(["Pão francês"]);
    expect(filterOptions(options, "", 2)).toHaveLength(2);
    expect(filterOptions(options, "xyz", 5)).toEqual([]);
  });
});

it("PDV: os produtos chegam iguais depois de compactados", () => {
  const products = [
    { id: "a", name: "Coxinha", unit: "UN", priceCents: 700, stockQty: "12.000", barcode: "789", sku: null },
    { id: "b", name: "Queijo", unit: "KG", priceCents: 4990, stockQty: "1.250", barcode: null, sku: "Q1" },
  ];
  expect(unpackProducts(packProducts(products))).toEqual([
    { ...products[0], stockQty: 12 },
    { ...products[1], stockQty: 1.25 },
  ]);
});
