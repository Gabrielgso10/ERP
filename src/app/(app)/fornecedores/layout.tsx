import { requireManagerModule } from "@/server/modules";

/** Módulo "compras": fornecedores só para dono/administrador e com o módulo ligado. */
export default async function Layout({ children }: { children: React.ReactNode }) {
  await requireManagerModule("compras");
  return children;
}
