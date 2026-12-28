import { secretProblem } from "@/lib/secrets";
import { removeLegacyFiscalLogs } from "./fiscal/workdir";

export async function prepareServer() {
  // Melhor não subir do que subir com uma chave que qualquer um conhece.
  const problems = [
    secretProblem("AUTH_SECRET", process.env.AUTH_SECRET),
    process.env.FISCAL_SECRET ? secretProblem("FISCAL_SECRET", process.env.FISCAL_SECRET) : null,
  ].filter(Boolean);
  if (problems.length) throw new Error(problems.join(" "));

  // Arquivos criados pelo servidor (XMLs, temporários do certificado) só para o usuário do processo.
  process.umask(0o077);
  removeLegacyFiscalLogs();
}
