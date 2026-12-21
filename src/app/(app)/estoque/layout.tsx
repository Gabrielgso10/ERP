import { requireManagerModule } from "@/server/modules";

/** Estoque (posição, inventário, ajustes e histórico): módulo de produtos, só dono/administrador. */
export default async function Layout({ children }: { children: React.ReactNode }) {
  await requireManagerModule("produtos");
  return children;
}
