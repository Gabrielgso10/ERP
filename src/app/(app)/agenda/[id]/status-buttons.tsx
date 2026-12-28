"use client";

import { useState, useTransition } from "react";
import { askConfirm } from "@/components/confirm";
import { useRouter } from "next/navigation";
import { Button, FormMessage } from "@/components/ui";
import { statusInfo, type AppointmentStatusValue } from "@/lib/agenda";
import { changeStatusAction } from "../actions";

const ACTION_LABEL: Record<AppointmentStatusValue, string> = {
  agendado: "Voltar para agendado",
  confirmado: "Confirmar",
  atendido: "Marcar como atendido",
  faltou: "Cliente faltou",
  cancelado: "Cancelar agendamento",
};

export function StatusButtons({ id, options }: { id: string; options: AppointmentStatusValue[] }) {
  const [pending, start] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const router = useRouter();

  if (options.length === 0) return null;
  return (
    <div className="flex flex-col gap-2">
      <div className="flex flex-wrap gap-2">
        {options.map((to) => (
          <Button
            key={to}
            type="button"
            variant={to === "cancelado" ? "danger" : to === "confirmado" ? "primary" : "secondary"}
            disabled={pending}
            onClick={async () => {
              if (
                to === "cancelado" &&
                !(await askConfirm({ message: "Cancelar este agendamento? O horário fica livre.", confirmLabel: "Cancelar agendamento", danger: true }))
              )
                return;
              setError(null);
              start(async () => {
                let res = await changeStatusAction(id, to);
                // Em folga ou feriado, só com confirmação. Se a folga mudar enquanto a pergunta está aberta, pergunta de novo.
                while (res.blocked) {
                  if (!(await askConfirm({ message: `${res.blocked} Encaixar mesmo assim?`, confirmLabel: "Encaixar mesmo assim" }))) return;
                  res = await changeStatusAction(id, to, res.blocked);
                }
                if (!res.ok) setError(res.message ?? "Não foi possível alterar.");
                else router.refresh();
              });
            }}
          >
            {ACTION_LABEL[to] ?? statusInfo(to).label}
          </Button>
        ))}
      </div>
      <FormMessage message={error ?? undefined} />
    </div>
  );
}
