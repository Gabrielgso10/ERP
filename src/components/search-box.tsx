import { Input } from "./ui";

/** Busca via querystring (?q=), funciona sem JavaScript. */
export function SearchBox({ q, placeholder }: { q?: string; placeholder: string }) {
  return (
    <form className="mb-4 flex gap-2">
      <Input name="q" defaultValue={q} placeholder={placeholder} className="w-full max-w-md" />
      <button className="rounded-md border border-slate-300 bg-white px-4 py-2 text-sm hover:bg-slate-50">Buscar</button>
    </form>
  );
}
