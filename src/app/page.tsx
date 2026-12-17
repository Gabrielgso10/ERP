import { ButtonLink } from "@/components/ui";
import { APP_NAME } from "@/lib/config";

export default function Home() {
  return (
    <main className="flex flex-1 flex-col items-center justify-center gap-6 px-4 py-16 text-center">
      <h1 className="text-4xl font-bold text-emerald-700">{APP_NAME}</h1>
      <p className="max-w-xl text-lg text-slate-600">
        O sistema de gestão para padarias, salões de beleza, barbearias e pequenos comércios. Clientes, produtos,
        serviços e estoque em um só lugar.
      </p>
      <div className="flex gap-3">
        <ButtonLink href="/cadastro">Criar conta grátis</ButtonLink>
        <ButtonLink href="/login" variant="secondary">
          Entrar
        </ButtonLink>
      </div>
    </main>
  );
}
