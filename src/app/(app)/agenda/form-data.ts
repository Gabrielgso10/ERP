import "server-only";
import { and, asc, eq } from "drizzle-orm";
import { db, schema } from "@/db";
import { listProfessionals } from "@/server/agenda";

/** Opções do formulário de agendamento: profissionais e serviços ativos, clientes ativos. */
export async function loadFormOptions(companyId: string) {
  const s = schema.services;
  const c = schema.customers;
  const [professionals, services, customers] = await Promise.all([
    listProfessionals(companyId, true),
    db
      .select({ id: s.id, name: s.name, priceCents: s.priceCents, durationMin: s.durationMin })
      .from(s)
      .where(and(eq(s.companyId, companyId), eq(s.active, true)))
      .orderBy(asc(s.name))
      .limit(500),
    db
      .select({ id: c.id, name: c.name, phone: c.phone })
      .from(c)
      .where(and(eq(c.companyId, companyId), eq(c.active, true)))
      .orderBy(asc(c.name))
      .limit(5000),
  ]);
  return {
    professionals: professionals.map((p) => ({ id: p.id, name: p.name, color: p.color })),
    services,
    customers,
  };
}
