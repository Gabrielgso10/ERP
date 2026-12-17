"use client";

import { useActionState } from "react";
import { Button, Field, FormMessage, Input } from "@/components/ui";
import { loginAction } from "../actions";

export function LoginForm() {
  const [state, action, pending] = useActionState(loginAction, {});
  const v = (k: string, d?: string | number | null) => state.values?.[k] ?? (d == null ? "" : String(d));
  return (
    <form action={action} className="flex flex-col gap-4">
      <FormMessage message={state.message} />
      <Field label="E-mail" name="email" error={state.errors?.email}>
        <Input name="email" defaultValue={v("email")} type="email" autoComplete="email" required />
      </Field>
      <Field label="Senha" name="password" error={state.errors?.password}>
        <Input name="password" type="password" autoComplete="current-password" required />
      </Field>
      <Button disabled={pending}>{pending ? "Entrando..." : "Entrar"}</Button>
    </form>
  );
}
