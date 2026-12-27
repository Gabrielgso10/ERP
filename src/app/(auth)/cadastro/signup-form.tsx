"use client";

import { useActionState } from "react";
import { Button, Field, FormMessage, Input } from "@/components/ui";
import { PASSWORD_RULES } from "@/lib/permissions";
import { signupAction } from "../actions";

export function SignupForm() {
  const [state, action, pending] = useActionState(signupAction, {});
  const v = (k: string, d?: string | number | null) => state.values?.[k] ?? (d == null ? "" : String(d));
  return (
    <form action={action} className="flex flex-col gap-4">
      <FormMessage message={state.message} />
      <Field label="Nome da empresa" name="companyName" error={state.errors?.companyName}>
        <Input name="companyName" defaultValue={v("companyName")} required />
      </Field>
      <Field label="Seu nome" name="name" error={state.errors?.name}>
        <Input name="name" defaultValue={v("name")} autoComplete="name" required />
      </Field>
      <Field label="E-mail" name="email" error={state.errors?.email}>
        <Input name="email" defaultValue={v("email")} type="email" autoComplete="email" required />
      </Field>
      <Field label="Senha" name="password" error={state.errors?.password} hint={PASSWORD_RULES}>
        <Input name="password" type="password" autoComplete="new-password" minLength={8} required />
      </Field>
      <Button disabled={pending}>{pending ? "Criando..." : "Criar conta"}</Button>
    </form>
  );
}
