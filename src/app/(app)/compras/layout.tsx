import { requireModule } from "@/server/modules";

/** Módulo "compras": gera contas a pagar e mexe no custo, então exige a permissão de compras. */
export default async function Layout({ children }: { children: React.ReactNode }) {
  await requireModule("compras", "compras");
  return children;
}
