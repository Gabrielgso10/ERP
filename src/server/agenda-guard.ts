import "server-only";
import { requireModule } from "./modules";

/** Agenda e profissionais só aparecem com o módulo "agenda" ligado (padrão em salão e barbearia). */
export async function requireAgenda() {
  return requireModule("agenda", "agenda");
}
