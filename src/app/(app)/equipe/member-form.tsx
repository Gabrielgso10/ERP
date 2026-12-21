"use client";

import { useActionState } from "react";
import { Button, ButtonLink, Field, FormMessage, Input, Select } from "@/components/ui";
import { ROLE_DESCRIPTIONS, ROLE_LABELS, ROLES, type Role } from "@/lib/permissions";
import { createMember, resetMemberPassword, updateMember } from "./actions";

function RoleSelect({ value, canOwner, error }: { value?: string; canOwner: boolean; error?: string }) {
  return (
    <Field label="Papel" name="role" error={error} hint="Define o que a pessoa vê e pode fazer.">
      <Select name="role" defaultValue={value ?? "staff"}>
        {ROLES.filter((r) => canOwner || r !== "owner").map((r) => (
          <option key={r} value={r}>
            {ROLE_LABELS[r]} — {ROLE_DESCRIPTIONS[r]}
          </option>
        ))}
      </Select>
    </Field>
  );
}

export function NewMemberForm({ canOwner }: { canOwner: boolean }) {
  const [state, action, pending] = useActionState(createMember, {});
  const v = (k: string) => state.values?.[k] ?? "";
  const e = state.errors ?? {};
  return (
    <form action={action} className="grid max-w-2xl gap-4">
      <FormMessage message={state.message} ok={state.ok} />
      <Field label="Nome *" name="name" error={e.name}>
        <Input name="name" defaultValue={v("name")} required />
      </Field>
      <Field label="E-mail (login) *" name="email" error={e.email}>
        <Input name="email" type="email" defaultValue={v("email")} autoComplete="off" required />
      </Field>
      <RoleSelect value={v("role") || "staff"} canOwner={canOwner} error={e.role} />
      <Field
        label="Senha provisória *"
        name="password"
        error={e.password}
        hint="Mínimo 8 caracteres, com letras e números. A pessoa troca no primeiro acesso."
      >
        <Input name="password" type="text" autoComplete="new-password" required />
      </Field>
      <div className="flex gap-2">
        <Button disabled={pending}>{pending ? "Salvando..." : "Cadastrar"}</Button>
        <ButtonLink href="/equipe" variant="secondary">
          Cancelar
        </ButtonLink>
      </div>
    </form>
  );
}

export function EditMemberForm({
  member,
  canOwner,
  isSelf,
}: {
  member: { id: string; name: string; role: Role; active: boolean };
  canOwner: boolean;
  isSelf: boolean;
}) {
  const [state, action, pending] = useActionState(updateMember.bind(null, member.id), {});
  const e = state.errors ?? {};
  return (
    <form action={action} className="grid max-w-2xl gap-4">
      <FormMessage message={state.message} ok={state.ok} />
      <Field label="Nome" name="name" error={e.name}>
        <Input name="name" defaultValue={state.values?.name ?? member.name} required />
      </Field>
      <RoleSelect value={state.values?.role ?? member.role} canOwner={canOwner || member.role === "owner"} error={e.role} />
      <label className="flex items-center gap-2 text-sm">
        <input type="checkbox" name="active" defaultChecked={member.active} disabled={isSelf} />
        Acesso ativo {isSelf && <span className="text-slate-500">(você não pode desativar o próprio acesso)</span>}
      </label>
      {isSelf && <input type="hidden" name="active" value="on" />}
      <div>
        <Button disabled={pending}>{pending ? "Salvando..." : "Salvar"}</Button>
      </div>
    </form>
  );
}

export function ResetPasswordForm({ id }: { id: string }) {
  const [state, action, pending] = useActionState(resetMemberPassword.bind(null, id), {});
  return (
    <form action={action} className="grid max-w-2xl gap-3">
      <FormMessage message={state.message} ok={state.ok} />
      <Field label="Nova senha provisória" name="password" error={state.errors?.password}>
        <Input name="password" type="text" autoComplete="new-password" required />
      </Field>
      <div>
        <Button variant="secondary" disabled={pending}>
          {pending ? "Salvando..." : "Definir senha provisória"}
        </Button>
      </div>
    </form>
  );
}
