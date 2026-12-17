import Link from "next/link";
import { LoginForm } from "./login-form";

export const metadata = { title: "Entrar" };

export default function LoginPage() {
  return (
    <>
      <h1 className="mb-4 text-xl font-semibold">Entrar</h1>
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
