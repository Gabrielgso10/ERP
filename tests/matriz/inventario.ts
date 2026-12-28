/**
 * Inventário do que o navegador alcança, lido do código (AST do TypeScript), não de uma lista à mão:
 * - todo export de módulo com "use server" no prólogo (server actions), em qualquer pasta de src/;
 * - toda página (page.*) e todo route handler (route.*) de src/app, com os métodos HTTP exportados;
 * - funções com "use server" no próprio corpo (ações inline), que não usamos e por isso aparecem à parte.
 * Vale para .ts, .tsx, .js, .jsx, .mjs e .cjs. `export * from` e `export { x } from` são seguidos até o
 * módulo de origem; um formato que o inventário não sabe ler faz ele falhar, em vez de esquecer a ação.
 * A matriz falha se algo daqui não estiver declarado em tabela.ts, ou se a tabela citar algo que sumiu.
 */
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";
import ts from "typescript";

const DEFAULT_ROOT = path.resolve(__dirname, "../..");
const CODE = /\.(ts|tsx|js|jsx|mjs|cjs)$/;
const EXTS = [".ts", ".tsx", ".js", ".jsx", ".mjs", ".cjs"];
const HTTP = ["GET", "HEAD", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"];

export class InventarioError extends Error {}

function walk(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const full = path.join(dir, name);
    return statSync(full).isDirectory() ? walk(full) : [full];
  });
}

function parse(file: string) {
  const kind = /\.(tsx|jsx)$/.test(file) ? ts.ScriptKind.TSX : /\.(js|mjs|cjs)$/.test(file) ? ts.ScriptKind.JS : ts.ScriptKind.TS;
  return ts.createSourceFile(file, readFileSync(file, "utf8"), ts.ScriptTarget.Latest, true, kind);
}

function hasModifier(node: ts.Node, kind: ts.SyntaxKind) {
  return ts.canHaveModifiers(node) && (ts.getModifiers(node) ?? []).some((m) => m.kind === kind);
}

/** Diretivas do prólogo (as strings soltas do começo do arquivo ou do corpo da função). */
function prologue(statements: readonly ts.Statement[]): string[] {
  const out: string[] = [];
  for (const st of statements) {
    if (!ts.isExpressionStatement(st) || !ts.isStringLiteral(st.expression)) break;
    out.push(st.expression.text);
  }
  return out;
}

export function isServerModule(sf: ts.SourceFile): boolean {
  return prologue(sf.statements).includes("use server");
}

/** Funções com "use server" no prólogo do próprio corpo, em qualquer posição do prólogo. */
export function inlineServerFunctions(sf: ts.SourceFile): number {
  let n = 0;
  const visit = (node: ts.Node) => {
    if (ts.isFunctionLike(node) && "body" in node && node.body && ts.isBlock(node.body as ts.Node)) {
      if (prologue((node.body as ts.Block).statements).includes("use server")) n++;
    }
    ts.forEachChild(node, visit);
  };
  visit(sf);
  return n;
}

function resolveModule(root: string, from: string, spec: string): string {
  const base = spec.startsWith("@/") ? path.join(root, "src", spec.slice(2)) : spec.startsWith(".") ? path.resolve(path.dirname(from), spec) : null;
  if (!base) throw new InventarioError(`${path.relative(root, from)}: reexportação de pacote externo ("${spec}") não é suportada pelo inventário`);
  const candidates = [base, ...EXTS.map((e) => base + e), ...EXTS.map((e) => path.join(base, "index" + e))];
  const hit = candidates.find((c) => existsSync(c) && statSync(c).isFile());
  if (!hit) throw new InventarioError(`${path.relative(root, from)}: não achei o módulo "${spec}" da reexportação`);
  return hit;
}

/** Nomes exportados em tempo de execução (tipos e interfaces ficam de fora), seguindo reexportações. */
export function exportedNames(sf: ts.SourceFile, root = DEFAULT_ROOT, seen = new Set<string>()): string[] {
  if (seen.has(sf.fileName)) return [];
  seen.add(sf.fileName);
  const names: string[] = [];
  for (const st of sf.statements) {
    if (ts.isFunctionDeclaration(st) && hasModifier(st, ts.SyntaxKind.ExportKeyword)) {
      names.push(hasModifier(st, ts.SyntaxKind.DefaultKeyword) ? "default" : st.name!.text);
    } else if (ts.isVariableStatement(st) && hasModifier(st, ts.SyntaxKind.ExportKeyword)) {
      for (const d of st.declarationList.declarations) {
        if (!ts.isIdentifier(d.name)) throw new InventarioError(`${path.relative(root, sf.fileName)}: export com desestruturação não é suportado pelo inventário`);
        names.push(d.name.text);
      }
    } else if (ts.isClassDeclaration(st) && hasModifier(st, ts.SyntaxKind.ExportKeyword)) {
      names.push(hasModifier(st, ts.SyntaxKind.DefaultKeyword) ? "default" : st.name!.text);
    } else if (ts.isExportDeclaration(st) && !st.isTypeOnly) {
      const spec = st.moduleSpecifier && ts.isStringLiteral(st.moduleSpecifier) ? st.moduleSpecifier.text : null;
      if (!st.exportClause) {
        // `export * from "./x"`: tudo o que x exporta, menos o default.
        const target = resolveModule(root, sf.fileName, spec!);
        names.push(...exportedNames(parse(target), root, seen).filter((n) => n !== "default"));
      } else if (ts.isNamespaceExport(st.exportClause)) {
        names.push(st.exportClause.name.text);
      } else {
        for (const e of st.exportClause.elements) if (!e.isTypeOnly) names.push(e.name.text);
      }
    } else if (ts.isExportAssignment(st)) {
      names.push("default");
    } else if (
      ts.isExpressionStatement(st) &&
      ts.isBinaryExpression(st.expression) &&
      /^(module\.exports|exports)\b/.test(st.expression.left.getText(sf))
    ) {
      throw new InventarioError(`${path.relative(root, sf.fileName)}: exports do CommonJS não são suportados pelo inventário`);
    }
  }
  return [...new Set(names)];
}

export function inventory(root = DEFAULT_ROOT) {
  const src = path.join(root, "src");
  const app = path.join(src, "app");
  const rel = (file: string) => path.relative(root, file).split(path.sep).join("/");
  const files = walk(src).filter((f) => CODE.test(f));
  const actions: string[] = [];
  const inline: string[] = [];
  for (const file of files) {
    const sf = parse(file);
    if (isServerModule(sf)) for (const name of exportedNames(sf, root)) actions.push(`${rel(file)}#${name}`);
    if (inlineServerFunctions(sf)) inline.push(rel(file));
  }
  const appFiles = existsSync(app) ? walk(app).filter((f) => CODE.test(f)) : [];
  const stem = (f: string) => path.basename(f).replace(CODE, "");
  const pages = appFiles.filter((f) => stem(f) === "page").map(rel);
  const routes = appFiles
    .filter((f) => stem(f) === "route")
    .flatMap((f) => exportedNames(parse(f), root).filter((n) => HTTP.includes(n)).map((m) => `${rel(f)}#${m}`));
  return { actions: actions.sort(), pages: pages.sort(), routes: routes.sort(), inline };
}
