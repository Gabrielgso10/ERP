import { requireModule } from "@/server/modules";

/** Estoque (posição, inventário, ajustes e histórico): módulo de produtos e permissão de estoque. */
export default async function Layout({ children }: { children: React.ReactNode }) {
  await requireModule("produtos", "estoque");
  return children;
}
