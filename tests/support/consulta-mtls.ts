import { request, type Server } from "node:https";
import type { consultarLocal } from "@/server/fiscal/consulta-local";

type Transporte = NonNullable<Parameters<typeof consultarLocal>[1]>;
export type Identidade = { cert: string; key: string };

// Apenas no laboratório: a porta vem do servidor criado pelo teste. Nenhum
// endereço ou opção de TLS é copiado da entrada, do ERP ou de variáveis de ambiente.
export function transporteLocal(servidor: Server, ca: string, cliente: Identidade): Transporte {
  return async ({ corpo, contentType, signal }) => {
    const destino = servidor.address();
    if (!destino || typeof destino === "string" || destino.address !== "127.0.0.1") {
      throw new Error("Servidor de laboratório indisponível");
    }
    return new Promise((resolve, reject) => {
      const falha = () => reject(new Error("Falha de transporte no laboratório"));
      const req = request({
        hostname: "127.0.0.1", port: destino.port, path: "/consulta", method: "POST",
        servername: "localhost", minVersion: "TLSv1.2", rejectUnauthorized: true,
        ca, cert: cliente.cert, key: cliente.key, agent: false, signal,
        headers: { "Content-Type": contentType, "Content-Length": Buffer.byteLength(corpo) },
      }, (res) => {
        res.on("error", falha);
        res.on("aborted", falha);
        const limite = 64 * 1024;
        if (res.statusCode !== 200 || res.headers["content-encoding"] ||
            !/^application\/soap\+xml(?:;|$)/i.test(res.headers["content-type"] ?? "") ||
            Number(res.headers["content-length"]) > limite) {
          res.destroy();
          return falha();
        }
        const partes: Buffer[] = [];
        let tamanho = 0;
        res.on("data", (parte: Buffer) => {
          tamanho += parte.length;
          if (tamanho > limite) {
            res.destroy();
            return falha();
          }
          partes.push(parte);
        });
        res.on("end", () => {
          if (!res.complete || signal.aborted) return falha();
          try {
            const texto = new TextDecoder("utf-8", { fatal: true }).decode(Buffer.concat(partes));
            resolve({ status: 200, corpo: texto });
          } catch {
            falha();
          }
        });
      });
      req.on("error", falha);
      req.end(corpo);
    });
  };
}
