"use client";

import { useTransition } from "react";
import { Button } from "./ui";

export function DeleteButton({ action, label = "Excluir" }: { action: () => Promise<void>; label?: string }) {
  const [pending, start] = useTransition();
  return (
    <Button
      type="button"
      variant="danger"
      disabled={pending}
      onClick={() => {
        if (window.confirm("Tem certeza que deseja excluir? Essa ação não pode ser desfeita.")) {
          start(() => action());
        }
      }}
    >
      {pending ? "Excluindo..." : label}
    </Button>
  );
}
