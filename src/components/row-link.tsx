"use client";

import Link from "next/link";
import { useState, type ComponentProps } from "react";

/**
 * Link de listas longas. O Link comum busca com antecedência tudo o que aparece na tela, o que em uma tabela
 * vira dezenas de pedidos de uma vez. Este só adianta a busca quando o dedo ou o mouse chega nele.
 */
export function RowLink(props: Omit<ComponentProps<typeof Link>, "prefetch">) {
  const [near, setNear] = useState(false);
  const warm = () => setNear(true);
  return <Link {...props} prefetch={near ? null : false} onPointerEnter={warm} onFocus={warm} />;
}
