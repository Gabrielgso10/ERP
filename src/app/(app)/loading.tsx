/** Esqueleto enquanto a tela carrega (aparece em conexões lentas). */
export default function Loading() {
  return (
    <div aria-busy="true" aria-label="Carregando">
      <div className="mb-6 h-8 w-56 skeleton rounded-md" />
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        {[0, 1, 2, 3].map((i) => (
          <div key={i} className="h-24 skeleton rounded-lg" />
        ))}
      </div>
      <div className="mt-6 h-64 skeleton rounded-lg" />
    </div>
  );
}
