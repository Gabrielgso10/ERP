import Link from "next/link";
import { RecoverForm } from "./recover-form";

export const metadata = { title: "Recuperar senha" };

export default function RecoverPage() {
  return (
    <>
      <h1 className="mb-2 text-2xl font-bold">Esqueci minha senha</h1>
      <p className="mb-2 text-sm text-slate-600">
        <strong className="text-slate-800">Funcionário ou gerente:</strong> peça ao administrador da empresa. Ele restaura a senha e desbloqueia o
        acesso em Equipe.
      </p>
      <p className="mb-6 text-sm text-slate-600">
        <strong className="text-slate-800">Administrador (dono):</strong> use abaixo o código de recuperação que você gerou em Minha conta.
      </p>
      <RecoverForm />
      <p className="mt-4 text-center text-sm">
        <Link href="/login" className="font-medium text-emerald-700 hover:underline">
          Voltar para a entrada
        </Link>
      </p>
    </>
  );
}
