"use client";

import { useTransition } from "react";
import { askConfirm } from "./confirm";
import { Button } from "./ui";

export function DeleteButton({ action, label = "Excluir" }: { action: () => Promise<void>; label?: string }) {
  const [pending, start] = useTransition();
  return (
    <Button
      type="button"
      variant="danger"
      disabled={pending}
      onClick={async () => {
        if (await askConfirm({ message: "Tem certeza que deseja excluir? Essa ação não pode ser desfeita.", confirmLabel: "Excluir", danger: true })) {
          start(() => action());
        }
      }}
    >
      {pending ? "Excluindo..." : label}
    </Button>
  );
}
