import { APP_NAME } from "@/lib/config";
import { cx } from "./ui";

/** Símbolo: um cupom com barras que crescem. Desenho igual ao de src/app/icon.svg. */
export function BrandMark({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 32 32" aria-hidden className={cx("shrink-0", className)}>
      <path d="M4 7a4 4 0 0 1 4-4h16a4 4 0 0 1 4 4v22l-4-2.6-4 2.6-4-2.6-4 2.6-4-2.6L4 29Z" fill="#f4bd50" />
      <path d="M10.5 19v-3M16 19v-6M21.5 19V9.5" stroke="#08291f" strokeWidth="3" strokeLinecap="round" />
    </svg>
  );
}

export function Brand({ className, markClassName = "size-7" }: { className?: string; markClassName?: string }) {
  return (
    <span className={cx("inline-flex items-center gap-2 font-display font-bold", className)}>
      <BrandMark className={markClassName} />
      {APP_NAME}
    </span>
  );
}
