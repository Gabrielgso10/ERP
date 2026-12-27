"use client";

import { useActionState, useState } from "react";
import { keepFields } from "@/components/keep-fields";
import { Button, ButtonLink, Field, FormMessage, Input, cx } from "@/components/ui";
import { PASSWORD_RULES, PERMISSIONS, samePermissions, type JobFunction, type Permission, type Role } from "@/lib/permissions";
import { createMember, resetMemberPassword, unlockMember, updateMember } from "./actions";
import { PermissionList } from "./permission-list";

/** "owner", "new", "none" ou o id de uma função da empresa. */
type Choice = string;

function Option({ value, choice, onChoose, label, description }: { value: Choice; choice: Choice | null; onChoose: (v: Choice) => void; label: string; description: string }) {
  return (
    <label
      className={cx(
        "flex cursor-pointer gap-3 rounded-lg border p-3 has-focus-visible:ring-4 has-focus-visible:ring-emerald-600/15",
        choice === value ? "border-emerald-600 bg-emerald-50" : "border-slate-300 bg-white hover:border-slate-400",
      )}
    >
      <input type="radio" name="function" value={value} checked={choice === value} onChange={() => onChoose(value)} className="mt-1 shrink-0" />
      <span>
        <span className="block text-sm font-semibold text-slate-900">{label}</span>
        <span className="block text-xs text-slate-600">{description}</span>
      </span>
    </label>
  );
}

/**
 * Função da pessoa e o que ela acessa. Escolher uma função marca os acessos dela; dá para ajustar a lista
 * sem mudar a função. "Nova função" cadastra a função junto com a pessoa.
 */
function AccessFields({
  choice: initialChoice,
  permissions: initialPermissions,
  functions,
  allowed,
  canOwner,
  allowNone,
  functionName,
  errors,
}: {
  choice: Choice | null;
  permissions: Permission[];
  functions: JobFunction[];
  /** Acessos de quem está cadastrando: ninguém dá o que não tem. */
  allowed: Permission[];
  canOwner: boolean;
  allowNone?: boolean;
  functionName?: string;
  errors: Record<string, string>;
}) {
  const [choice, setChoice] = useState(initialChoice);
  const [permissions, setPermissions] = useState(initialPermissions);
  const current = functions.find((f) => f.id === choice);
  const own = (list: Permission[]) => list.filter((p) => allowed.includes(p));

  function choose(value: Choice) {
    setChoice(value);
    const fn = functions.find((f) => f.id === value);
    if (fn) setPermissions(own(fn.permissions));
  }

  return (
    <>
      <fieldset>
        <legend className="mb-2 text-sm font-medium text-slate-700">Função *</legend>
        <div className="grid gap-2 sm:grid-cols-2">
          {functions.map((f) => (
            <Option
              key={f.id}
              value={f.id}
              choice={choice}
              onChoose={choose}
              label={f.name}
              description={PERMISSIONS.filter((p) => f.permissions.includes(p.key))
                .map((p) => p.label)
                .join(", ")}
            />
          ))}
          <Option value="new" choice={choice} onChoose={choose} label="+ Nova função" description="Dê um nome e marque os acessos. Ela fica salva para os próximos usuários." />
          {allowNone && <Option value="none" choice={choice} onChoose={choose} label="Sem função" description="Só os acessos marcados para esta pessoa." />}
          {canOwner && <Option value="owner" choice={choice} onChoose={choose} label="Administrador" description="Acesso a tudo. Cria usuários e funções." />}
        </div>
        {errors.function && <p className="mt-2 text-xs text-red-600">{errors.function}</p>}
      </fieldset>

      {choice === "new" && (
        <Field label="Nome da nova função *" name="functionName" error={errors.functionName} hint="Use o nome que a sua empresa usa. Exemplo: Balconista.">
          <Input name="functionName" defaultValue={functionName} maxLength={60} required />
        </Field>
      )}

      {choice !== null && choice !== "owner" && (
        <PermissionList
          legend={choice === "new" ? "O que esta função acessa" : "O que esta pessoa pode acessar"}
          value={permissions}
          allowed={allowed}
          onChange={setPermissions}
          error={errors.permissions}
        />
      )}
      {current && !samePermissions(permissions, current.permissions) && (
        <p className="text-sm text-slate-600">
          Acessos diferentes da função {current.name}. O ajuste vale só para esta pessoa.{" "}
          <button type="button" onClick={() => setPermissions(own(current.permissions))} className="font-medium text-emerald-700 underline">
            Voltar aos acessos da função
          </button>
        </p>
      )}
    </>
  );
}

export function NewMemberForm({ canOwner, functions, allowed }: { canOwner: boolean; functions: JobFunction[]; allowed: Permission[] }) {
  const [state, action, pending] = useActionState(createMember, {});
  const v = (k: string) => state.values?.[k] ?? "";
  const e = state.errors ?? {};
  return (
    <form action={action} onSubmit={keepFields(action)} className="grid max-w-3xl gap-4">
      <FormMessage message={state.message} ok={state.ok} />
      <Field label="Nome *" name="name" error={e.name}>
        <Input name="name" defaultValue={v("name")} required />
      </Field>
      <Field label="E-mail (login) *" name="email" error={e.email}>
        <Input name="email" type="email" defaultValue={v("email")} autoComplete="off" required />
      </Field>
      <AccessFields
        choice={functions.length ? null : "new"}
        permissions={[]}
        functions={functions}
        allowed={allowed}
        canOwner={canOwner}
        functionName={v("functionName")}
        errors={e}
      />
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
  functions,
  allowed,
  canOwner,
  isSelf,
}: {
  member: { id: string; name: string; role: Role; active: boolean; functionId: string | null; label: string; permissions: Permission[] };
  functions: JobFunction[];
  allowed: Permission[];
  canOwner: boolean;
  isSelf: boolean;
}) {
  const [state, action, pending] = useActionState(updateMember.bind(null, member.id), {});
  const e = state.errors ?? {};
  return (
    <form action={action} onSubmit={keepFields(action)} className="grid max-w-3xl gap-4">
      <FormMessage message={state.message} ok={state.ok} />
      <Field label="Nome" name="name" error={e.name}>
        <Input name="name" defaultValue={state.values?.name ?? member.name} required />
      </Field>
      {isSelf ? (
        <p className="text-sm text-slate-600">
          Função: <strong>{member.label}</strong> <span className="text-slate-500">(você não pode mudar o próprio acesso)</span>
        </p>
      ) : (
        <AccessFields
          // Depois de salvar, volta a partir do que ficou gravado (a função nova vira uma das opções).
          key={`${member.role}-${member.functionId}-${member.permissions.join()}`}
          choice={member.role === "owner" ? "owner" : (member.functionId ?? "none")}
          permissions={member.permissions}
          functions={functions}
          allowed={allowed}
          canOwner={canOwner}
          allowNone
          functionName={state.values?.functionName}
          errors={e}
        />
      )}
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
