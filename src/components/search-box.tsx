import { Search } from "lucide-react";
import { Input } from "./ui";

/** Busca via querystring (?q=), funciona sem JavaScript. */
export function SearchBox({ q, placeholder }: { q?: string; placeholder: string }) {
  return (
    <form className="mb-4 flex gap-2">
      <div className="relative w-full max-w-md">
        <Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-slate-400" aria-hidden />
        <Input key={q} name="q" defaultValue={q} placeholder={placeholder} className="w-full pl-9" />
      </div>
      <button className="btn-secondary">Buscar</button>
    </form>
  );
}
