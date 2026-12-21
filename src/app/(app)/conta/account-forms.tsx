"use client";

import { useActionState } from "react";
import { Button, Field, FormMessage, Input } from "@/components/ui";
import { changeOwnPassword, updateOwnProfile } from "./actions";

export function ChangePasswordForm({ forced = false }: { forced?: boolean }) {
  const [state, action, pending] = useActionState(changeOwnPassword, {});
  const e = state.errors ?? {};
  return (
    <form action={action} className="grid max-w-md gap-4">
      <FormMessage message={state.message} ok={state.ok} />
      {forced && <input type="hidden" name="forced" value="1" />}
      <Field label={forced ? "Senha provisória (a que você recebeu)" : "Senha atual"} name="current" error={e.current}>
        <Input name="current" type="password" autoComplete="current-password" required />
      </Field>
      <Field label="Nova senha" name="password" error={e.password} hint="Mínimo 8 caracteres, com letras e números.">
        <Input name="password" type="password" autoComplete="new-password" required />
      </Field>
      <Field label="Repita a nova senha" name="confirm" error={e.confirm}>
        <Input name="confirm" type="password" autoComplete="new-password" required />
      </Field>
      <div>
        <Button disabled={pending}>{pending ? "Salvando..." : forced ? "Criar senha e entrar" : "Trocar senha"}</Button>
      </div>
    </form>
  );
}

export function ProfileForm({ name }: { name: string }) {
  const [state, action, pending] = useActionState(updateOwnProfile, {});
  return (
    <form action={action} className="grid max-w-md gap-4">
      <FormMessage message={state.message} ok={state.ok} />
      <Field label="Seu nome" name="name" error={state.errors?.name}>
        <Input name="name" defaultValue={name} required />
      </Field>
      <div>
        <Button variant="secondary" disabled={pending}>
          {pending ? "Salvando..." : "Salvar nome"}
        </Button>
      </div>
    </form>
  );
}
