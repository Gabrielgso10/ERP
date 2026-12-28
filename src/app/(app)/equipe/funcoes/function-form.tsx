"use client";

import { useActionState, useState } from "react";
import { keepFields } from "@/components/keep-fields";
import { Button, ButtonLink, Field, FormMessage, Input } from "@/components/ui";
import { PERMISSIONS, samePermissions, type JobFunction, type Permission } from "@/lib/permissions";
import { createFunction, updateFunction } from "../actions";
import { PermissionList } from "../permission-list";

type Member = { id: string; name: string; permissions: Permission[]; blocked: boolean };

const labels = (list: Permission[]) =>
  PERMISSIONS.filter((p) => list.includes(p.key))
    .map((p) => p.label)
    .join(", ");

/** O que muda para a pessoa se ela ficar igual à função. */
function difference(member: Member, permissions: Permission[]): string {
  const gains = labels(permissions.filter((p) => !member.permissions.includes(p)));
  const loses = labels(member.permissions.filter((p) => !permissions.includes(p)));
  return [gains && `Passaria a ter: ${gains}.`, loses && `Deixaria de ter: ${loses}.`].filter(Boolean).join(" ");
}

export function FunctionForm({
  fn,
  allowed,
  following = 0,
  different = [],
}: {
  /** Sem função = cadastro novo. */
  fn?: JobFunction;
  allowed: Permission[];
  /** Quantas pessoas têm os acessos iguais aos da função, e quem tem acessos diferentes. */
  following?: number;
  different?: Member[];
}) {
  const [state, action, pending] = useActionState(fn ? updateFunction.bind(null, fn.id) : createFunction, {});
  const [permissions, setPermissions] = useState<Permission[]>(fn?.permissions ?? []);
  const [apply, setApply] = useState(true);
  const [align, setAlign] = useState<string[]>([]);
  const e = state.errors ?? {};
  return (
    <form action={action} onSubmit={keepFields(action)} className="grid max-w-3xl gap-4">
      <FormMessage message={state.message} ok={state.ok} />
      <Field label="Nome da função *" name="name" error={e.name} hint="Use o nome que a sua empresa usa. Exemplo: Balconista.">
        <Input name="name" defaultValue={state.values?.name ?? fn?.name} maxLength={60} required />
      </Field>
      <PermissionList legend="O que esta função acessa" value={permissions} allowed={allowed} onChange={setPermissions} error={e.permissions} />
      {following > 0 && (
        <label className="flex gap-2 text-sm">
          <input type="checkbox" name="applyToMembers" checked={apply} onChange={(ev) => setApply(ev.target.checked)} className="mt-0.5 shrink-0" />
          <span>
            Mudar também {following === 1 ? "a pessoa que já está" : `as ${following} pessoas que já estão`} nesta função
            <span className="block text-xs text-slate-500">
              Vale já no próximo clique. Desmarcado, quem já está fica com os acessos de antes e aparece aqui com acessos diferentes.
            </span>
          </span>
        </label>
      )}
      {different.length > 0 && (
        <fieldset className="rounded-lg border border-slate-200 bg-white p-4">
          <legend className="px-1 text-sm font-medium text-slate-700">Pessoas com acessos diferentes desta função</legend>
          <p className="mb-3 text-xs text-slate-500">
            Elas foram ajustadas uma a uma ou ficaram com os acessos de antes de uma mudança na função. Só mudam se você marcar aqui.
          </p>
          <div className="space-y-2">
            {different.map((m) => (
              <label key={m.id} className="flex gap-2 text-sm has-disabled:opacity-50">
                <input
                  type="checkbox"
                  name="align"
                  value={m.id}
                  checked={align.includes(m.id)}
                  disabled={m.blocked}
                  onChange={(ev) => setAlign(ev.target.checked ? [...align, m.id] : align.filter((id) => id !== m.id))}
                  className="mt-0.5 shrink-0"
                />
                <span>
                  Deixar {m.name} igual à função
                  <span className="block text-xs text-slate-500">
                    {m.blocked
                      ? "Esta pessoa tem acessos que você não tem."
                      : samePermissions(m.permissions, permissions)
                        ? "Já fica igual com os acessos marcados acima."
                        : difference(m, permissions)}
                  </span>
                </span>
              </label>
            ))}
          </div>
        </fieldset>
      )}
      <div className="flex gap-2">
        <Button disabled={pending}>{pending ? "Salvando..." : fn ? "Salvar" : "Cadastrar função"}</Button>
        <ButtonLink href="/equipe/funcoes" variant="secondary">
          {fn ? "Voltar" : "Cancelar"}
        </ButtonLink>
      </div>
    </form>
  );
}
