"use client";

import { usePathname, useSearchParams } from "next/navigation";
import { useEffect, useState } from "react";

/**
 * Barra fina no topo enquanto um link interno carrega. Mostra que o clique valeu mesmo quando só o
 * filtro da mesma tela muda (nesse caso não há esqueleto de carregamento).
 */
export function NavProgress() {
  const url = `${usePathname()}?${useSearchParams()}`;
  // Guarda de qual endereço o clique saiu: quando o endereço muda, a barra some sozinha.
  const [from, setFrom] = useState<string | null>(null);

  useEffect(() => {
    let timer: ReturnType<typeof setTimeout>;
    const onClick = (e: MouseEvent) => {
      if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
      const link = (e.target as Element).closest?.("a");
      if (!link || link.target || link.hasAttribute("download") || link.origin !== location.origin) return;
      if (link.pathname === location.pathname && link.search === location.search) return;
      setFrom(url);
      clearTimeout(timer);
      timer = setTimeout(() => setFrom(null), 8000);
    };
    // Captura: o Link do Next cancela o evento padrão antes de ele chegar ao documento.
    document.addEventListener("click", onClick, true);
    return () => {
      document.removeEventListener("click", onClick, true);
      clearTimeout(timer);
    };
  }, [url]);

  if (from !== url) return null;
  return <div aria-hidden className="nav-progress pointer-events-none fixed inset-x-0 top-0 z-50 h-0.5 origin-left bg-honey print:hidden" />;
}
