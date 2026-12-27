import type { ComponentProps } from "react";
import { Input, cx } from "@/components/ui";
import { formatQuantity } from "@/lib/format";
import { isMeasured, unitName } from "@/lib/units";

/** Etiqueta da unidade. Peso e volume usam a cor do tema; o que se conta em inteiros fica neutro. */
export function UnitTag({ unit, className }: { unit: string; className?: string }) {
  return (
    <span
      title={unitName(unit)}
      className={cx(
        "inline-block rounded px-1.5 py-0.5 text-xs leading-none font-semibold",
        isMeasured(unit) ? "bg-emerald-100 text-emerald-900" : "bg-slate-200 text-slate-800",
        className,
      )}
    >
      {unit}
    </span>
  );
}

/** Quantidade sempre com a unidade ao lado, sem quebrar a linha entre as duas. */
export function Qty({ value, unit, signed, className }: { value: string | number; unit: string; signed?: boolean; className?: string }) {
  return (
    <span className={cx("whitespace-nowrap", className)}>
      {signed && Number(value) > 0 && "+"}
      {formatQuantity(value)} <UnitTag unit={unit} />
    </span>
  );
}

/** Campo de quantidade com a unidade dentro dele. */
export function QtyInput({ unit, className, ...props }: ComponentProps<"input"> & { unit?: string }) {
  return (
    <span className={cx("relative block", className)}>
      <Input inputMode="decimal" {...props} className={cx("w-full", unit && "pr-14")} />
      {unit && <UnitTag unit={unit} className="pointer-events-none absolute top-1/2 right-2 -translate-y-1/2" />}
    </span>
  );
}
