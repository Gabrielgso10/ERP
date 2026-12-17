import { ButtonLink } from "@/components/ui";

export default function NotFound() {
  return (
    <div className="flex flex-1 flex-col items-center justify-center gap-4 p-10 text-center">
      <h1 className="text-2xl font-semibold">Página não encontrada</h1>
      <p className="text-slate-600">O registro não existe ou não pertence à sua empresa.</p>
      <ButtonLink href="/painel">Voltar ao painel</ButtonLink>
    </div>
  );
}
