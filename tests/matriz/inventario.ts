/**
 * Inventário do que o navegador alcança, lido do código (AST do TypeScript), não de uma lista à mão:
 * - todo export de módulo com "use server" no topo (server actions), em qualquer pasta de src/;
 * - toda página (page.tsx) e todo route handler (route.ts) de src/app, com os métodos HTTP exportados.
 * A matriz falha se algo daqui não estiver declarado em tabela.ts, ou se a tabela citar algo que sumiu.
 */
import { readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";
import ts from "typescript";

const ROOT = path.resolve(__dirname, "../..");
const SRC = path.join(ROOT, "src");
const APP = path.join(SRC, "app");

function walk(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const full = path.join(dir, name);
    return statSync(full).isDirectory() ? walk(full) : [full];
  });
}

const rel = (file: string) => path.relative(ROOT, file).split(path.sep).join("/");

function parse(file: string) {
  return ts.createSourceFile(file, readFileSync(file, "utf8"), ts.ScriptTarget.Latest, true, file.endsWith("x") ? ts.ScriptKind.TSX : ts.ScriptKind.TS);
}

function hasModifier(node: ts.Node, kind: ts.SyntaxKind) {
  return ts.canHaveModifiers(node) && (ts.getModifiers(node) ?? []).some((m) => m.kind === kind);
}

/** Nomes exportados em tempo de execução (tipos e interfaces ficam de fora). */
export function exportedNames(sf: ts.SourceFile): string[] {
  const names: string[] = [];
  for (const st of sf.statements) {
    if (ts.isFunctionDeclaration(st) && hasModifier(st, ts.SyntaxKind.ExportKeyword)) {
      names.push(hasModifier(st, ts.SyntaxKind.DefaultKeyword) ? "default" : st.name!.text);
    } else if (ts.isVariableStatement(st) && hasModifier(st, ts.SyntaxKind.ExportKeyword)) {
      for (const d of st.declarationList.declarations) if (ts.isIdentifier(d.name)) names.push(d.name.text);
    } else if (ts.isClassDeclaration(st) && hasModifier(st, ts.SyntaxKind.ExportKeyword)) {
      names.push(hasModifier(st, ts.SyntaxKind.DefaultKeyword) ? "default" : st.name!.text);
    } else if (ts.isExportDeclaration(st) && !st.isTypeOnly) {
      // `export { a, b as c }` e `export * from` também publicam ações.
      if (!st.exportClause) names.push(`* from ${(st.moduleSpecifier as ts.StringLiteral).text}`);
      else if (ts.isNamedExports(st.exportClause)) for (const e of st.exportClause.elements) if (!e.isTypeOnly) names.push(e.name.text);
    } else if (ts.isExportAssignment(st)) {
      names.push("default");
    }
  }
  return names;
}

/** "use server" no topo do arquivo (diretiva de módulo). */
export function isServerModule(sf: ts.SourceFile): boolean {
  for (const st of sf.statements) {
    if (!ts.isExpressionStatement(st) || !ts.isStringLiteral(st.expression)) return false;
    if (st.expression.text === "use server") return true;
  }
  return false;
}

/** "use server" dentro de uma função (ação inline): não usamos; se aparecer, precisa entrar na matriz. */
export function inlineServerFunctions(sf: ts.SourceFile): number {
  let n = 0;
  const visit = (node: ts.Node) => {
    if ((ts.isFunctionLike(node) && "body" in node && node.body && ts.isBlock(node.body as ts.Node))) {
      const first = (node.body as ts.Block).statements[0];
      if (first && ts.isExpressionStatement(first) && ts.isStringLiteral(first.expression) && first.expression.text === "use server") n++;
    }
    ts.forEachChild(node, visit);
  };
  visit(sf);
  return n;
}

const HTTP = ["GET", "HEAD", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"];

export function inventory() {
  const files = walk(SRC).filter((f) => /\.(ts|tsx)$/.test(f));
  const actions: string[] = [];
  const inline: string[] = [];
  for (const file of files) {
    const sf = parse(file);
    if (isServerModule(sf)) for (const name of exportedNames(sf)) actions.push(`${rel(file)}#${name}`);
    if (inlineServerFunctions(sf)) inline.push(rel(file));
  }
  const appFiles = walk(APP);
  const pages = appFiles.filter((f) => path.basename(f) === "page.tsx").map(rel);
  const routes = appFiles
    .filter((f) => path.basename(f) === "route.ts")
    .flatMap((f) => exportedNames(parse(f)).filter((n) => HTTP.includes(n)).map((m) => `${rel(f)}#${m}`));
  return { actions: actions.sort(), pages: pages.sort(), routes: routes.sort(), inline };
}
