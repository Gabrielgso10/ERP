import Link from "next/link";
import { CompanyLogo } from "@/components/company-logo";
import { FormMessage } from "@/components/ui";
import { rememberedBranding } from "@/server/branding";
import { LoginForm } from "./login-form";

export const metadata = { title: "Entrar" };

export default async function LoginPage({ searchParams }: { searchParams: Promise<{ recuperada?: string }> }) {
  const { recuperada } = await searchParams;
  const brand = await rememberedBranding();
  return (
    <>
      {brand?.logoVersion && <CompanyLogo version={brand.logoVersion} name={brand.name} className="mb-6 h-24 w-full p-0" />}
      <h1 className="mb-4 text-2xl font-bold">Entrar</h1>
      {recuperada && (
        <div className="mb-4">
          <FormMessage ok message="Senha criada. Entre com ela e gere outro código de recuperação em Minha conta: o que você usou não vale mais." />
        </div>
      )}
      <LoginForm />
      <p className="mt-4 text-center text-sm">
        <Link href="/recuperar" className="font-medium text-emerald-700 hover:underline">
          Esqueci minha senha
        </Link>
      </p>
      <p className="mt-4 text-center text-sm text-slate-600">
        Ainda não tem conta?{" "}
        <Link href="/cadastro" className="font-medium text-emerald-700 hover:underline">
          Cadastre sua empresa
        </Link>
      </p>
    </>
  );
}
