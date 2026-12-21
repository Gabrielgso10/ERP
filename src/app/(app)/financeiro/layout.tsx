import { requireManagerModule } from "@/server/modules";

/** Módulo "financeiro": some do menu e da URL quando a empresa o desliga em Configurações. */
export default async function Layout({ children }: { children: React.ReactNode }) {
  await requireManagerModule("financeiro");
  return children;
}
