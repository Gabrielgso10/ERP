"use client";

import { useMemo, type ComponentProps } from "react";
import { unpackProducts, type PackedProduct } from "./pack";
import { Pos } from "./pos";

/** Recebe os produtos compactados e entrega a lista completa ao PDV, que busca e lê códigos sem ir ao servidor. */
export function PosLoader({ products, ...props }: Omit<ComponentProps<typeof Pos>, "products"> & { products: PackedProduct[] }) {
  const list = useMemo(() => unpackProducts(products), [products]);
  return <Pos {...props} products={list} />;
}
