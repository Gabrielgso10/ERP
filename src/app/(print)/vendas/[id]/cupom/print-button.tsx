"use client";

import { useEffect } from "react";

export function PrintButton({ auto }: { auto: boolean }) {
  useEffect(() => {
    if (auto) window.print();
  }, [auto]);
  return (
    <div className="mb-4 flex gap-2 print:hidden">
      <button onClick={() => window.print()} className="rounded-md bg-emerald-600 px-4 py-2 text-sm font-medium text-white">
        Imprimir
      </button>
      <button onClick={() => window.close()} className="rounded-md border border-slate-300 px-4 py-2 text-sm">
        Fechar
      </button>
    </div>
  );
}
