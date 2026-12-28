"use client";

import { useActionState, useTransition } from "react";
import { Button, Card, FormMessage, Input } from "@/components/ui";
import type { CategoryKind } from "@/db/schema";
import { addCategory, deleteCategory, loadSampleData } from "./actions";

const KIND_LABEL: Record<CategoryKind, string> = {
  produto: "Produtos",
  servico: "Serviços",
  pagar: "Contas a pagar",
  receber: "Contas a receber",
};

type Row = { id: string; kind: CategoryKind; name: string };

export function CategoryManager({ categories }: { categories: Row[] }) {
  return (
    <div className="grid gap-4 md:grid-cols-2">
      {(Object.keys(KIND_LABEL) as CategoryKind[]).map((kind) => (
        <KindCard key={kind} kind={kind} rows={categories.filter((c) => c.kind === kind)} />
      ))}
    </div>
  );
}

function KindCard({ kind, rows }: { kind: CategoryKind; rows: Row[] }) {
  const [state, action, pending] = useActionState(addCategory, {});
  const [removing, start] = useTransition();
  return (
    <Card className="text-sm">
      <h3 className="mb-2 font-medium">{KIND_LABEL[kind]}</h3>
      {rows.length === 0 ? (
        <p className="mb-3 text-slate-500">Nenhuma categoria.</p>
      ) : (
        <ul className="mb-3 flex flex-wrap gap-2">
          {rows.map((c) => (
            <li key={c.id} className="flex items-center gap-1 rounded-full border border-slate-200 bg-slate-50 py-0.5 pr-1 pl-3">
              {c.name}
              <button
                type="button"
                aria-label={`Remover ${c.name}`}
                disabled={removing}
                onClick={() => start(() => deleteCategory(c.id))}
                className="rounded-full px-1.5 text-slate-400 hover:bg-red-50 hover:text-red-600"
              >
                ×
              </button>
            </li>
          ))}
        </ul>
      )}
      <form action={action} className="flex gap-2">
        <input type="hidden" name="kind" value={kind} />
        <Input id={`cat-${kind}`} name="name" placeholder="Nova categoria" aria-label={`Nova categoria de ${KIND_LABEL[kind].toLowerCase()}`} className="min-w-0 flex-1" />
        <Button variant="secondary" disabled={pending}>
          Adicionar
        </Button>
      </form>
      <div className="mt-2">
        <FormMessage message={state.message} ok={state.ok} />
      </div>
    </Card>
  );
}

export function SampleDataButton() {
  const [state, action, pending] = useActionState(loadSampleData, {});
  return (
    <form action={action} className="flex flex-col items-start gap-2">
      <Button variant="secondary" disabled={pending}>
        {pending ? "Criando..." : "Criar dados de exemplo"}
      </Button>
      <FormMessage message={state.message} ok={state.ok} />
    </form>
  );
}
