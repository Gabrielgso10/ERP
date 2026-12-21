"use client";

import { useEffect } from "react";
import { Button, ButtonLink } from "@/components/ui";

/** Erro inesperado numa tela: mostra uma mensagem amigável em vez da tela branca. */
export default function AppError({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  useEffect(() => {
    console.error(error);
  }, [error]);
  return (
    <div className="mx-auto flex max-w-lg flex-col items-center gap-4 py-16 text-center">
      <h1 className="text-2xl font-semibold text-slate-900">Algo deu errado</h1>
      <p className="text-slate-600">
        Não conseguimos carregar esta tela. Tente de novo; se continuar, avise o suporte
        {error.digest ? (
          <>
            {" "}informando o código <code className="rounded bg-slate-100 px-1">{error.digest}</code>
          </>
        ) : null}
        .
      </p>
      <div className="flex gap-2">
        <Button onClick={() => reset()}>Tentar de novo</Button>
        <ButtonLink href="/painel" variant="secondary">
          Ir para o painel
        </ButtonLink>
      </div>
    </div>
  );
}
