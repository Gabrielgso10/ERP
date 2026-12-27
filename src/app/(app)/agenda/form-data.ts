import "server-only";
import { and, asc, eq } from "drizzle-orm";
import { db, schema } from "@/db";
import { customerOption } from "@/server/customers";
import { listProfessionals } from "@/server/agenda";

/** Opções do formulário de agendamento: profissionais e serviços ativos e o cliente já escolhido (os demais vêm pela busca). */
export async function loadFormOptions(companyId: string, customerId?: string | null) {
  const s = schema.services;
  const [professionals, services, customer] = await Promise.all([
    listProfessionals(companyId, true),
    db
      .select({ id: s.id, name: s.name, priceCents: s.priceCents, durationMin: s.durationMin })
      .from(s)
      .where(and(eq(s.companyId, companyId), eq(s.active, true)))
      .orderBy(asc(s.name))
      .limit(500),
    customerOption(companyId, customerId),
  ]);
  return {
    professionals: professionals.map((p) => ({ id: p.id, name: p.name, color: p.color })),
    services,
    customer,
  };
}
