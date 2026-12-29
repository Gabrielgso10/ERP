import Link from "next/link";
import { Printer } from "lucide-react";
import { and, asc, eq } from "drizzle-orm";
import { db, schema } from "@/db";
import { getCurrentCompany, requirePermission } from "@/server/auth";
import { getOpenCashRegister } from "@/server/cash";
import { Card, PageHeader } from "@/components/ui";
import { OpenCashForm } from "../caixa/cash-forms";
import type { PosAppointment } from "./pos";
import { packProducts } from "./pack";
import { PosLoader } from "./pos-loader";
import { getAppointmentForCheckout } from "@/server/agenda";
import { canCharge, formatTime, toLocal } from "@/lib/agenda";
import { hasModule } from "@/lib/segments";
import { can } from "@/lib/permissions";
import { isUuid } from "@/lib/ids";

export const metadata = { title: "PDV" };

/** Produtos que vêm junto com a tela: já dá para procurar neles enquanto o restante chega. */
const FIRST = 24;

/** Entrega depois do conteúdo da tela: sem essa espera, a lista grande iria na frente e seguraria o PDV. */
function later<T>(value: T): Promise<T> {
  return new Promise((resolve) => setTimeout(() => resolve(value), 20));
}

export default async function PosPage({ searchParams }: { searchParams: Promise<{ agendamento?: string }> }) {
  const session = await requirePermission("vender");
  const company = await getCurrentCompany();
  const { agendamento } = await searchParams;
  const register = await getOpenCashRegister(session.companyId);

  if (!register) {
    return (
      <>
        <PageHeader title="Ponto de venda" />
        <Card className="max-w-xl">
          <h2 className="mb-1 font-semibold">O caixa está fechado</h2>
          {can(session, "caixa") ? (
            <>
              <p className="mb-4 text-sm text-slate-500">Abra o caixa para começar a vender.</p>
              <OpenCashForm />
            </>
          ) : (
            <p className="text-sm text-slate-500">Peça a quem cuida do caixa para abrir e atualize esta página.</p>
          )}
        </Card>
      </>
    );
  }

  const p = schema.products;
  const s = schema.services;
  const pr = schema.professionals;
  const [products, services, professionals] = await Promise.all([
    hasModule(company, "produtos")
      ? db
          .select({ id: p.id, name: p.name, unit: p.unit, priceCents: p.priceCents, stockQty: p.stockQty, barcode: p.barcode, sku: p.sku })
          .from(p)
          .where(and(eq(p.companyId, session.companyId), eq(p.active, true), eq(p.sellable, true)))
          .orderBy(asc(p.name))
          .limit(5000)
      : Promise.resolve([]),
    hasModule(company, "servicos")
      ? db
          .select({ id: s.id, name: s.name, priceCents: s.priceCents, durationMin: s.durationMin })
          .from(s)
          .where(and(eq(s.companyId, session.companyId), eq(s.active, true)))
          .orderBy(asc(s.name))
          .limit(1000)
      : Promise.resolve([]),
    hasModule(company, "agenda")
      ? db
          .select({ id: pr.id, name: pr.name })
          .from(pr)
          .where(and(eq(pr.companyId, session.companyId), eq(pr.active, true)))
          .orderBy(asc(pr.name))
      : Promise.resolve([]),
  ]);

  // Cobrança de um agendamento: abre o PDV com cliente e serviços já no carrinho.
  let appointment: PosAppointment | null = null;
  let appointmentError: string | null = null;
  if (agendamento && isUuid(agendamento) && hasModule(company, "agenda")) {
    const a = await getAppointmentForCheckout(session.companyId, agendamento);
    if (!a) appointmentError = "Agendamento não encontrado.";
    else if (!canCharge(a.status, !!a.saleId)) appointmentError = a.saleId ? "Este atendimento já foi cobrado." : "Agendamento cancelado ou com falta não pode ser cobrado.";
    else {
      const when = toLocal(a.startsAt);
      appointment = {
        id: a.id,
        label: `${a.customerName} · ${formatTime(when.minutes)} com ${a.professionalName}`,
        customer: a.customerId ? { id: a.customerId, name: a.customerName } : null,
        professionalId: a.professionalId,
        serviceIds: a.serviceIds,
      };
    }
  }

  const packed = packProducts(products);

  return (
    <>
      <PageHeader
        title="Ponto de venda"
        actions={
          <Link href="/aparelhos" className="btn-secondary">
            <Printer className="mr-2 size-4" aria-hidden /> Aparelhos
          </Link>
        }
      />
      <PosLoader
        // Chave estável pela URL: depois de cobrar, a página recarrega (o agendamento já tem venda)
        // e o PDV precisa continuar mostrando a tela de "venda registrada".
        key={agendamento ?? "avulsa"}
        appointment={appointment}
        notice={appointmentError}
        first={packed.slice(0, FIRST)}
        rest={packed.length > FIRST ? later(packed.slice(FIRST)) : null}
        services={services}
        professionals={professionals}
        servicesFirst={hasModule(company, "agenda")}
        credit={hasModule(company, "crediario") && can(session, "crediario")}
        operator={`${session.companyId}:${session.userId}`}
      />
    </>
  );
}
