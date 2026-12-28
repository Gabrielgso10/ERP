import { requireModule } from "@/server/modules";

/** Módulo "compras": fornecedores exigem a permissão de compras e o módulo ligado. */
export default async function Layout({ children }: { children: React.ReactNode }) {
  await requireModule("compras", "compras");
  return children;
}
