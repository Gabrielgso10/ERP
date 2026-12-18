import { requireManagerModule } from "@/server/modules";

/** Módulo "relatorios": some do menu e da URL quando a empresa o desliga em Configurações. */
export default async function Layout({ children }: { children: React.ReactNode }) {
  await requireManagerModule("relatorios");
  return children;
}
