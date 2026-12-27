import { chmodSync, mkdirSync, readdirSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";

const root = () => process.env.FISCAL_DATA_DIR || path.join(tmpdir(), "erp-fiscal");

/** Pasta dos XMLs da empresa, legível só pelo usuário do servidor. */
export function workDir(companyId: string) {
  const dir = path.join(root(), companyId);
  mkdirSync(dir, { recursive: true, mode: 0o700 });
  chmodSync(dir, 0o700);
  return dir;
}

const LIBRARY_LOG = /^(app|error|http)(\.\d+)?\.jsonl$/;

/**
 * Versões anteriores ligavam o log em arquivo da biblioteca fiscal, que inclui dados que devem ficar
 * só no banco, cifrados. O log foi desligado; aqui saem os arquivos que já existiam (só os dela).
 */
export function removeLegacyFiscalLogs() {
  let companies: string[];
  try {
    companies = readdirSync(/* turbopackIgnore: true */ root());
  } catch {
    return; // Ainda não houve emissão real.
  }
  for (const company of companies) {
    const dir = path.join(root(), company, "logs");
    let files: string[];
    try {
      files = readdirSync(/* turbopackIgnore: true */ dir);
    } catch {
      continue;
    }
    for (const file of files.filter((f) => LIBRARY_LOG.test(f))) {
      try {
        rmSync(path.join(dir, file));
      } catch (err) {
        console.error(`Apague à mão o log antigo do emissor fiscal em ${dir}:`, (err as Error).message);
      }
    }
  }
}
