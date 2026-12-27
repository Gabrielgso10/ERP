import Link from "next/link";
import { CompanyLogo } from "@/components/company-logo";
import { rememberedBranding } from "@/server/branding";
import { LoginForm } from "./login-form";

export const metadata = { title: "Entrar" };

export default async function LoginPage() {
  const brand = await rememberedBranding();
  return (
    <>
      {brand?.logoVersion && <CompanyLogo version={brand.logoVersion} name={brand.name} className="mb-6 h-24 w-full p-0" />}
      <h1 className="mb-4 text-2xl font-bold">Entrar</h1>
      <LoginForm />
      <p className="mt-4 text-center text-sm text-slate-600">
        Ainda não tem conta?{" "}
        <Link href="/cadastro" className="font-medium text-emerald-700 hover:underline">
          Cadastre sua empresa
        </Link>
      </p>
    </>
  );
}
