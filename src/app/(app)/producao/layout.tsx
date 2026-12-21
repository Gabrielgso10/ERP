import { requireModule } from "@/server/modules";

/** Módulo "producao": some do menu e da URL quando a empresa o desliga em Configurações. */
export default async function Layout({ children }: { children: React.ReactNode }) {
  await requireModule("producao");
  return children;
}
