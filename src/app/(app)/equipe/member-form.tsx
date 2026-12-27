"use client";

import { useActionState, useState } from "react";
import { Button, ButtonLink, Field, FormMessage, Input, cx } from "@/components/ui";
import {
  PASSWORD_RULES,
  PERMISSIONS,
  PROFILES,
  ROLE_LABELS,
  profileOf,
  togglePermission,
  type Permission,
  type ProfileKey,
  type Role,
} from "@/lib/permissions";
import { createMember, resetMemberPassword, unlockMember, updateMember } from "./actions";

type Choice = "owner" | "admin" | ProfileKey | "personalizado";

const CHOICES: { value: Choice; label: string; description: string }[] = [
  { value: "owner", label: ROLE_LABELS.owner, description: "Acesso a tudo. Cria usuários e define o que cada um acessa." },
  { value: "admin", label: ROLE_LABELS.admin, description: "Acesso a tudo, inclusive faturamento e equipe. Só não mexe em donos." },
  ...PROFILES.map((p) => ({ value: p.key, label: p.label, description: p.description })),
  { value: "personalizado", label: "Personalizado", description: "Você marca abaixo só o que a pessoa pode acessar." },
];

const GROUPS = [...new Set(PERMISSIONS.map((p) => p.group))];

/**
 * Tipo de acesso e, para funcionário, a lista do que ele pode fazer. Escolher um tipo pronto marca a
 * lista; mexer na lista muda o tipo para "Personalizado" (ou para o tipo pronto que ficar igual).
 */
function AccessFields({
  role: initialRole,
  permissions: initialPermissions,
  canOwner,
  locked,
  errors,
}: {
  role: Role | null;
  permissions: Permission[];
  canOwner: boolean;
  /** Ninguém muda o próprio acesso. */
  locked?: boolean;
  errors: Record<string, string>;
}) {
  const [role, setRole] = useState(initialRole);
  const [permissions, setPermissions] = useState(initialPermissions);
  const [custom, setCustom] = useState(false);
  const choice: Choice | null = role === null ? null : role !== "staff" ? role : custom ? "personalizado" : (profileOf(permissions) ?? "personalizado");

  function choose(value: Choice) {
    if (value === "owner" || value === "admin") return setRole(value);
    setRole("staff");
    setCustom(value === "personalizado");
    const profile = PROFILES.find((p) => p.key === value);
    if (profile) setPermissions(profile.permissions);
  }

  if (locked && role) {
    return (
      <>
        <input type="hidden" name="role" value={role} />
        <p className="text-sm text-slate-600">
          Tipo de acesso: <strong>{ROLE_LABELS[role]}</strong> <span className="text-slate-500">(você não pode mudar o próprio acesso)</span>
        </p>
      </>
    );
  }

  return (
    <>
      <input type="hidden" name="role" value={role ?? ""} />
      <fieldset>
        <legend className="mb-2 text-sm font-medium text-slate-700">Tipo de acesso *</legend>
        <div className="grid gap-2 sm:grid-cols-2">
          {CHOICES.filter((c) => canOwner || c.value !== "owner").map((c) => (
            <label
              key={c.value}
              className={cx(
                "flex cursor-pointer gap-3 rounded-lg border p-3 has-focus-visible:ring-4 has-focus-visible:ring-emerald-600/15",
                choice === c.value ? "border-emerald-600 bg-emerald-50" : "border-slate-300 bg-white hover:border-slate-400",
              )}
            >
              <input type="radio" name="profile" value={c.value} checked={choice === c.value} onChange={() => choose(c.value)} className="mt-1 shrink-0" />
              <span>
                <span className="block text-sm font-semibold text-slate-900">{c.label}</span>
                <span className="block text-xs text-slate-600">{c.description}</span>
              </span>
            </label>
          ))}
        </div>
        {errors.role && <p className="mt-2 text-xs text-red-600">{errors.role}</p>}
      </fieldset>

      {role === "staff" && (
        <fieldset className="rounded-lg border border-slate-200 bg-white p-4">
          <legend className="px-1 text-sm font-medium text-slate-700">O que esta pessoa pode acessar</legend>
          {errors.permissions && <p className="mb-3 text-xs text-red-600">{errors.permissions}</p>}
          <div className="grid gap-x-8 gap-y-5 sm:grid-cols-2">
            {GROUPS.map((g) => (
              <div key={g} role="group" aria-label={g}>
                <p className="mb-2 text-sm font-semibold text-slate-900">{g}</p>
                <div className="space-y-2">
                  {PERMISSIONS.filter((p) => p.group === g).map((p) => (
                    <label key={p.key} className="flex gap-2 text-sm">
                      <input
                        type="checkbox"
                        name="permissions"
                        value={p.key}
                        checked={permissions.includes(p.key)}
                        onChange={(e) => {
                          setCustom(false);
                          setPermissions(togglePermission(permissions, p.key, e.target.checked));
                        }}
                        className="mt-0.5 shrink-0"
                      />
                      <span>
                        {p.label}
                        <span className="block text-xs text-slate-500">{p.hint}</span>
                      </span>
                    </label>
                  ))}
                </div>
              </div>
            ))}
          </div>
        </fieldset>
      )}
    </>
  );
}

export function NewMemberForm({ canOwner }: { canOwner: boolean }) {
  const [state, action, pending] = useActionState(createMember, {});
  const v = (k: string) => state.values?.[k] ?? "";
  const e = state.errors ?? {};
  return (
    <form action={action} className="grid max-w-3xl gap-4">
      <FormMessage message={state.message} ok={state.ok} />
      <Field label="Nome *" name="name" error={e.name}>
        <Input name="name" defaultValue={v("name")} required />
      </Field>
      <Field label="E-mail (login) *" name="email" error={e.email}>
        <Input name="email" type="email" defaultValue={v("email")} autoComplete="off" required />
      </Field>
      <AccessFields role={null} permissions={[]} canOwner={canOwner} errors={e} />
      <Field
        label="Senha provisória *"
        name="password"
        error={e.password}
        hint={`${PASSWORD_RULES} A pessoa troca no primeiro acesso.`}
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
  member: { id: string; name: string; role: Role; active: boolean; permissions: Permission[] };
  canOwner: boolean;
  isSelf: boolean;
}) {
  const [state, action, pending] = useActionState(updateMember.bind(null, member.id), {});
  const e = state.errors ?? {};
  return (
    <form action={action} className="grid max-w-3xl gap-4">
      <FormMessage message={state.message} ok={state.ok} />
      <Field label="Nome" name="name" error={e.name}>
        <Input name="name" defaultValue={state.values?.name ?? member.name} required />
      </Field>
      <AccessFields role={member.role} permissions={member.permissions} canOwner={canOwner || member.role === "owner"} locked={isSelf} errors={e} />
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

/** Fica na tela depois de desbloquear, para mostrar o resultado. Sem bloqueio, não aparece. */
export function UnlockForm({ id, minutes }: { id: string; minutes: number }) {
  const [state, action, pending] = useActionState(unlockMember.bind(null, id), {});
  if (state.message) return <FormMessage message={state.message} ok={state.ok} />;
  if (minutes === 0) return null;
  return (
    <form action={action} className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-amber-300 bg-amber-50 p-4">
      <p className="text-sm text-amber-900">
        <strong>Bloqueado por errar a senha.</strong> Libera sozinho em {minutes} minuto{minutes > 1 ? "s" : ""}.
      </p>
      <Button disabled={pending}>{pending ? "Desbloqueando..." : "Desbloquear agora"}</Button>
    </form>
  );
}

export function ResetPasswordForm({ id }: { id: string }) {
  const [state, action, pending] = useActionState(resetMemberPassword.bind(null, id), {});
  return (
    <form action={action} className="grid max-w-2xl gap-3">
      <FormMessage message={state.message} ok={state.ok} />
      <Field label="Nova senha provisória" name="password" error={state.errors?.password} hint={PASSWORD_RULES}>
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
