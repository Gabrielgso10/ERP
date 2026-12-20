/** Esqueleto enquanto a tela carrega (aparece em conexões lentas). */
export default function Loading() {
  return (
    <div className="animate-pulse" aria-busy="true" aria-label="Carregando">
      <div className="mb-6 h-8 w-56 rounded bg-slate-200" />
      <div className="grid gap-4 md:grid-cols-4">
        {[0, 1, 2, 3].map((i) => (
          <div key={i} className="h-24 rounded-lg bg-slate-200" />
        ))}
      </div>
      <div className="mt-6 h-64 rounded-lg bg-slate-200" />
    </div>
  );
}
