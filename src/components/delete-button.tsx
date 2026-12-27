"use client";

import { useTransition } from "react";
import { askConfirm } from "./confirm";
import { Button } from "./ui";

export function DeleteButton({
  action,
  label = "Excluir",
  message = "Tem certeza que deseja excluir? Essa ação não pode ser desfeita.",
}: {
  action: () => Promise<void>;
  label?: string;
  message?: string;
}) {
  const [pending, start] = useTransition();
  return (
    <Button
      type="button"
      variant="danger"
      disabled={pending}
      onClick={async () => {
        if (await askConfirm({ message, confirmLabel: "Excluir", danger: true })) {
          start(() => action());
        }
      }}
    >
      {pending ? "Excluindo..." : label}
    </Button>
  );
}
