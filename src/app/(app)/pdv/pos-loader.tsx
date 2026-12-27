"use client";

import { useEffect, useMemo, useState, type ComponentProps } from "react";
import { unpackProducts, type PackedProduct } from "./pack";
import { Pos } from "./pos";

/**
 * Recebe os produtos compactados em duas partes: os primeiros vêm com a tela, e o restante chega logo atrás,
 * na mesma resposta. O PDV aparece sem esperar o cadastro inteiro e depois busca e lê códigos sem ir ao servidor.
 */
export function PosLoader({
  first,
  rest,
  ...props
}: Omit<ComponentProps<typeof Pos>, "products" | "loadingProducts"> & { first: PackedProduct[]; rest: Promise<PackedProduct[]> | null }) {
  const [all, setAll] = useState<PackedProduct[] | null>(null);
  useEffect(() => {
    if (!rest) return;
    let alive = true;
    // Depois de uma venda chega uma lista nova; até ela terminar, a anterior continua valendo.
    rest.then((rows) => alive && setAll([...first, ...rows]));
    return () => {
      alive = false;
    };
  }, [first, rest]);
  const list = useMemo(() => unpackProducts(rest && all ? all : first), [first, rest, all]);
  return <Pos {...props} products={list} loadingProducts={rest !== null && all === null} />;
}
