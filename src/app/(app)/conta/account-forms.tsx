"use client";

import { useActionState } from "react";
import { Button, Field, FormMessage, Input } from "@/components/ui";
import { PASSWORD_RULES } from "@/lib/permissions";
import { changeOwnPassword, createRecoveryCode, updateOwnProfile } from "./actions";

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
      <Field label="Nova senha" name="password" error={e.password} hint={PASSWORD_RULES}>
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

export function RecoveryCodeForm({ exists }: { exists: boolean }) {
  const [state, action, pending] = useActionState(createRecoveryCode, {});
  if (state.code) {
    return (
      <div role="status">
        <p className="mb-2 text-sm font-medium text-slate-800">Copie agora: este código não aparece de novo.</p>
        <p data-recovery-code className="rounded-md border border-slate-300 bg-slate-50 px-4 py-3 font-mono text-lg font-semibold break-words select-all">
          {state.code}
        </p>
        <p className="mt-2 text-sm text-slate-500">
          Guarde fora do computador, como um papel no cofre. Quem tiver o código e o seu e-mail entra na sua conta. Ele vale uma vez.
        </p>
      </div>
    );
  }
  return (
    <form action={action} className="grid max-w-md gap-4">
      <FormMessage message={state.message} ok={state.ok} />
      <Field
        label="Confirme sua senha"
        name="recoveryPassword"
        error={state.errors?.recoveryPassword}
        hint={exists ? "Você já tem um código. Gerar outro cancela o anterior." : undefined}
      >
        <Input name="recoveryPassword" type="password" autoComplete="current-password" required />
      </Field>
      <div>
        <Button variant="secondary" disabled={pending}>
          {pending ? "Gerando..." : exists ? "Gerar novo código" : "Gerar código"}
        </Button>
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
