"use client";

import { usePathname, useRouter } from "next/navigation";
import { normalizeCode } from "@/lib/scanner";
import { useScanner } from "./use-scanner";

/** Nas listas, ler um código de barras faz a busca por ele. */
export function ScanToSearch() {
  const router = useRouter();
  const pathname = usePathname();
  useScanner((code) => router.push(`${pathname}?q=${encodeURIComponent(normalizeCode(code))}`));
  return null;
}
