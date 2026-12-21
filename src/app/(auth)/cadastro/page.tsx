import Link from "next/link";
import { SignupForm } from "./signup-form";

export const metadata = { title: "Criar conta" };

export default function SignupPage() {
  return (
    <>
      <h1 className="mb-1 text-xl font-semibold">Cadastre sua empresa</h1>
      <p className="mb-4 text-sm text-slate-600">Grátis para começar. Você vira o administrador da conta.</p>
      <SignupForm />
      <p className="mt-4 text-center text-sm text-slate-600">
        Já tem conta?{" "}
        <Link href="/login" className="font-medium text-emerald-700 hover:underline">
          Entrar
        </Link>
      </p>
    </>
  );
}
