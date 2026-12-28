/**
 * Regressão do inventário da matriz de permissões: formatos que ele precisa enxergar (ou recusar com erro),
 * numa árvore de arquivos sintética.
 */
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterAll, describe, expect, it } from "vitest";
import { inventory, InventarioError } from "./matriz/inventario";

const roots: string[] = [];
afterAll(() => roots.forEach((r) => rmSync(r, { recursive: true, force: true })));

function tree(files: Record<string, string>) {
  const root = mkdtempSync(path.join(tmpdir(), "inventario-"));
  roots.push(root);
  for (const [name, body] of Object.entries(files)) {
    const full = path.join(root, name);
    mkdirSync(path.dirname(full), { recursive: true });
    writeFileSync(full, body);
  }
  return root;
}

describe("inventário da matriz", () => {
  it("acha ações em .ts, .tsx, .js, .jsx e .mjs, com alias nomeado e export default", () => {
    const inv = inventory(
      tree({
        "src/a.ts": `"use server";\nexport async function um() {}\nasync function x() {}\nexport { x as dois };`,
        "src/b.tsx": `"use server";\nexport const tres = async () => {};`,
        "src/c.js": `"use server";\nexport async function quatro() {}`,
        "src/d.jsx": `"use server";\nexport default async function () {}`,
        "src/e.mjs": `"use server";\nexport async function cinco() {}`,
        "src/f.ts": `export async function naoServidor() {}`,
      }),
    );
    expect(inv.actions).toEqual(["src/a.ts#dois", "src/a.ts#um", "src/b.tsx#tres", "src/c.js#quatro", "src/d.jsx#default", "src/e.mjs#cinco"]);
  });

  it('"use server" depois de outra diretiva no prólogo ainda conta', () => {
    const inv = inventory(
      tree({
        "src/a.ts": `"use strict";\n"use server";\nexport async function um() {}`,
        "src/b.ts": `export function f() {\n  "use strict";\n  "use server";\n}`,
      }),
    );
    expect(inv.actions).toEqual(["src/a.ts#um"]);
    expect(inv.inline).toEqual(["src/b.ts"]);
  });

  it("segue export * e export { x } from até o módulo de origem, também com @/", () => {
    const inv = inventory(
      tree({
        "src/server/impl.ts": `export async function um() {}\nexport async function dois() {}\nexport default async function () {}`,
        "src/server/outro.ts": `export async function tres() {}`,
        "src/acoes.ts": `"use server";\nexport * from "./server/impl";\nexport { tres } from "@/server/outro";`,
        "src/app/x/handlers.ts": `export async function GET() {}\nexport async function POST() {}\nexport const ajuda = 1;`,
        "src/app/x/route.ts": `export * from "./handlers";`,
        "src/app/y/route.js": `export async function DELETE() {}`,
      }),
    );
    expect(inv.actions).toEqual(["src/acoes.ts#dois", "src/acoes.ts#tres", "src/acoes.ts#um"]);
    expect(inv.routes).toEqual(["src/app/x/route.ts#GET", "src/app/x/route.ts#POST", "src/app/y/route.js#DELETE"]);
  });

  it("acha page.jsx, page.js e page.tsx", () => {
    const inv = inventory(
      tree({
        "src/app/a/page.tsx": `export default function P() { return null; }`,
        "src/app/b/page.jsx": `export default function P() { return null; }`,
        "src/app/c/page.js": `export default function P() { return null; }`,
        "src/app/c/pagina.js": `export default function P() { return null; }`,
      }),
    );
    expect(inv.pages).toEqual(["src/app/a/page.tsx", "src/app/b/page.jsx", "src/app/c/page.js"]);
  });

  it("falha com erro claro no que não sabe ler, em vez de esquecer a ação", () => {
    expect(() => inventory(tree({ "src/a.ts": `"use server";\nexport * from "pacote-externo";` }))).toThrow(InventarioError);
    expect(() => inventory(tree({ "src/a.ts": `"use server";\nexport * from "./nao-existe";` }))).toThrow(/não achei o módulo/);
    expect(() => inventory(tree({ "src/a.js": `"use server";\nmodule.exports.um = async () => {};` }))).toThrow(/CommonJS/);
    expect(() => inventory(tree({ "src/a.ts": `"use server";\nexport const { um, dois } = obj;` }))).toThrow(/desestruturação/);
  });

  it("o inventário do projeto lê tudo sem erro", () => {
    const inv = inventory();
    expect(inv.actions.length).toBeGreaterThan(0);
    expect(inv.pages.length).toBeGreaterThan(0);
  });
});
