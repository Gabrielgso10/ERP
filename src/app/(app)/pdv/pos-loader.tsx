"use client";

import { useEffect, useMemo, useState, type ComponentProps } from "react";
import { unpackProducts, type PackedProduct } from "./pack";
import { Pos } from "./pos";

/** Espera pelo restante da lista antes de oferecer "tentar de novo". */
const PATIENCE_MS = 15_000;

/**
 * Recebe os produtos compactados em duas partes: os primeiros vêm com a tela, e o restante chega logo atrás,
 * na mesma resposta. O PDV aparece sem esperar o cadastro inteiro e depois busca e lê códigos sem ir ao servidor.
 */
export function PosLoader({
  first,
  rest,
  ...props
}: Omit<ComponentProps<typeof Pos>, "products" | "loadingProducts" | "productsFailed"> & { first: PackedProduct[]; rest: Promise<PackedProduct[]> | null }) {
  const [all, setAll] = useState<PackedProduct[] | null>(null);
  /** O envio que falhou. Guardar qual foi (e não só "falhou") faz o aviso sumir quando chega um envio novo. */
  const [failed, setFailed] = useState<typeof rest>(null);
  useEffect(() => {
    if (!rest) return;
    let alive = true;
    // Depois de uma venda chega uma lista nova; até ela terminar, a anterior continua valendo.
    // Resposta de um envio antigo que chega atrasada é ignorada (alive).
    const fail = () => alive && setFailed(rest);
    // Conexão cortada no meio da página não rejeita a promessa nem encerra o documento: o envio só nunca
    // termina. Por isso o prazo. Se a lista chegar depois dele, o aviso some.
    const timer = setTimeout(fail, PATIENCE_MS);
    rest.then((rows) => {
      if (!alive) return;
      clearTimeout(timer);
      setAll([...first, ...rows]);
      setFailed(null);
    }, fail);
    return () => {
      alive = false;
      clearTimeout(timer);
    };
  }, [first, rest]);
  const list = useMemo(() => unpackProducts(rest && all ? all : first), [first, rest, all]);
  return <Pos {...props} products={list} loadingProducts={rest !== null && all === null} productsFailed={rest !== null && failed === rest} />;
}
