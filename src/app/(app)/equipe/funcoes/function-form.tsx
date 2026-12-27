"use client";

import { useActionState, useState } from "react";
import { keepFields } from "@/components/keep-fields";
import { Button, ButtonLink, Field, FormMessage, Input } from "@/components/ui";
import type { JobFunction, Permission } from "@/lib/permissions";
import { createFunction, updateFunction } from "../actions";
import { PermissionList } from "../permission-list";

export function FunctionForm({
  fn,
  allowed,
  following = 0,
  adjusted = 0,
}: {
  /** Sem função = cadastro novo. */
  fn?: JobFunction;
  allowed: Permission[];
  /** Pessoas com os acessos iguais aos da função e pessoas ajustadas individualmente. */
  following?: number;
  adjusted?: number;
}) {
  const [state, action, pending] = useActionState(fn ? updateFunction.bind(null, fn.id) : createFunction, {});
  const [permissions, setPermissions] = useState<Permission[]>(fn?.permissions ?? []);
  const [apply, setApply] = useState(true);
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
              Vale já no próximo clique. Desmarcado, a mudança só vale para quem for cadastrado daqui em diante.
            </span>
          </span>
        </label>
      )}
      {adjusted > 0 && (
        <p className="text-sm text-slate-600">
          {adjusted === 1 ? "1 pessoa tem" : `${adjusted} pessoas têm`} acessos ajustados individualmente e não {adjusted === 1 ? "muda" : "mudam"} com
          a função.
        </p>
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
