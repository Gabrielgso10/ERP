import Link from "next/link";
import type { ComponentProps, ReactNode } from "react";
import { CircleAlert, CircleCheck, Inbox } from "lucide-react";

export function cx(...c: (string | false | null | undefined)[]) {
  return c.filter(Boolean).join(" ");
}

export function Field({
  label,
  name,
  error,
  hint,
  className,
  children,
}: {
  label: string;
  name: string;
  error?: string;
  hint?: string;
  className?: string;
  children?: ReactNode;
}) {
  return (
    <div className={cx("flex min-w-0 flex-col gap-1", className)}>
      <label htmlFor={name} className="text-sm font-medium text-slate-700">
        {label}
      </label>
      {children}
      {hint && !error && <p className="text-xs text-slate-500">{hint}</p>}
      {error && <p className="animate-rise text-xs text-red-600">{error}</p>}
    </div>
  );
}

export function Input({ className, ...props }: ComponentProps<"input">) {
  return (
    <input
      id={props.name}
      className={cx(
        "rounded-md border border-slate-300 bg-white px-3 py-2 text-sm shadow-sm outline-none placeholder:text-slate-400 hover:border-slate-400 focus:border-emerald-600 focus:ring-4 focus:ring-emerald-600/15",
        className,
      )}
      {...props}
    />
  );
}

export function Select({ className, ...props }: ComponentProps<"select">) {
  return (
    <select
      id={props.name}
      className={cx(
        "rounded-md border border-slate-300 bg-white px-3 py-2 text-sm shadow-sm outline-none placeholder:text-slate-400 hover:border-slate-400 focus:border-emerald-600 focus:ring-4 focus:ring-emerald-600/15",
        className,
      )}
      {...props}
    />
  );
}

export function Textarea({ className, ...props }: ComponentProps<"textarea">) {
  return (
    <textarea
      id={props.name}
      className={cx(
        "rounded-md border border-slate-300 bg-white px-3 py-2 text-sm shadow-sm outline-none placeholder:text-slate-400 hover:border-slate-400 focus:border-emerald-600 focus:ring-4 focus:ring-emerald-600/15",
        className,
      )}
      {...props}
    />
  );
}

const btn = {
  primary: "bg-emerald-600 text-white shadow-sm hover:bg-emerald-700 hover:shadow-md",
  secondary: "border border-slate-300 bg-white text-slate-700 shadow-sm hover:border-slate-400 hover:bg-slate-50",
  danger: "bg-red-600 text-white shadow-sm hover:bg-red-700 hover:shadow-md",
};

export function Button({
  variant = "primary",
  className,
  ...props
}: ComponentProps<"button"> & { variant?: keyof typeof btn }) {
  return (
    <button
      className={cx(
        "inline-flex items-center justify-center rounded-md px-4 py-2 text-sm font-semibold active:scale-[0.98] disabled:opacity-50 disabled:shadow-none disabled:active:scale-100",
        btn[variant],
        className,
      )}
      {...props}
    />
  );
}

export function ButtonLink({
  variant = "primary",
  className,
  ...props
}: ComponentProps<typeof Link> & { variant?: keyof typeof btn }) {
  return (
    <Link
      className={cx(
        "tap inline-flex items-center justify-center rounded-md px-4 py-2 text-sm font-semibold active:scale-[0.98]",
        btn[variant],
        className,
      )}
      {...props}
    />
  );
}

export function PageHeader({ title, actions }: { title: string; actions?: ReactNode }) {
  return (
    <div className="mb-6 flex flex-wrap items-center justify-between gap-3">
      <h1 className="text-2xl font-bold text-slate-900 md:text-3xl">{title}</h1>
      <div className="flex flex-wrap items-center gap-2">{actions}</div>
    </div>
  );
}

export function Card({ className, ...props }: ComponentProps<"div">) {
  return (
    <div className={cx("min-w-0 rounded-lg border border-slate-200 bg-white p-4 shadow-sm sm:p-5", className)} {...props} />
  );
}

export function FormMessage({ message, ok }: { message?: string; ok?: boolean }) {
  if (!message) return null;
  const Icon = ok ? CircleCheck : CircleAlert;
  return (
    <p
      role="status"
      className={cx(
        "flex animate-rise items-start gap-2 rounded-md px-3 py-2 text-sm",
        ok ? "bg-success-50 text-success-800" : "bg-red-50 text-red-700",
      )}
    >
      <Icon className="mt-0.5 size-4 shrink-0" aria-hidden />
      <span>{message}</span>
    </p>
  );
}

export function EmptyState({ children }: { children: ReactNode }) {
  return (
    <div className="flex flex-col items-center gap-3 rounded-lg border border-dashed border-slate-300 bg-white/60 p-10 text-center text-sm text-slate-500">
      <span className="grid size-12 place-items-center rounded-full bg-emerald-50 text-emerald-600">
        <Inbox className="size-6" aria-hidden />
      </span>
      <div>{children}</div>
    </div>
  );
}

export function Badge({ active }: { active: boolean }) {
  return (
    <span
      className={cx(
        "rounded-full px-2 py-0.5 text-xs font-medium",
        active ? "bg-success-100 text-success-800" : "bg-slate-100 text-slate-600",
      )}
    >
      {active ? "Ativo" : "Inativo"}
    </span>
  );
}
