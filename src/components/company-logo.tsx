import { cx } from "./ui";

/** Logo da empresa sobre fundo branco, para aparecer bem em qualquer tema. */
export function CompanyLogo({ version, name, className }: { version: string; name: string; className?: string }) {
  return (
    <span className={cx("inline-flex items-center justify-center rounded-md bg-white p-1.5", className)}>
      {/* eslint-disable-next-line @next/next/no-img-element -- imagem do banco, já reduzida e protegida pela sessão */}
      <img src={`/logo?v=${version}`} alt={`Logo de ${name}`} className="max-h-full max-w-full object-contain" />
    </span>
  );
}
