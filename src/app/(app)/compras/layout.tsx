import { requireManagerModule } from "@/server/modules";

/** Módulo "compras": gera contas a pagar e mexe no custo, então só dono/administrador. */
export default async function Layout({ children }: { children: React.ReactNode }) {
  await requireManagerModule("compras");
  return children;
}
