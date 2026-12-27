import { requireModule } from "@/server/modules";

/** Módulo "produtos": some do menu e da URL de quem não tem a permissão ou quando a empresa o desliga. */
export default async function Layout({ children }: { children: React.ReactNode }) {
  await requireModule("produtos", "consulta");
  return children;
}
