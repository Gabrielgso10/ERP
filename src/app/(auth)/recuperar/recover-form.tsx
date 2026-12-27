"use client";

import { useActionState } from "react";
import { Button, Field, FormMessage, Input } from "@/components/ui";
import { PASSWORD_RULES } from "@/lib/permissions";
import { recoverPasswordAction } from "../actions";

export function RecoverForm() {
  const [state, action, pending] = useActionState(recoverPasswordAction, {});
  const e = state.errors ?? {};
  return (
    <form action={action} className="flex flex-col gap-4">
      <FormMessage message={state.message} />
      <Field label="E-mail" name="email" error={e.email}>
        <Input name="email" type="email" autoComplete="email" defaultValue={state.values?.email} required />
      </Field>
      <Field label="Código de recuperação" name="code" error={e.code}>
        <Input name="code" autoComplete="off" autoCapitalize="characters" spellCheck={false} className="font-mono" required />
      </Field>
      <Field label="Nova senha" name="password" error={e.password} hint={PASSWORD_RULES}>
        <Input name="password" type="password" autoComplete="new-password" required />
      </Field>
      <Field label="Repita a nova senha" name="confirm" error={e.confirm}>
        <Input name="confirm" type="password" autoComplete="new-password" required />
      </Field>
      <Button disabled={pending}>{pending ? "Salvando..." : "Criar nova senha"}</Button>
    </form>
  );
}
