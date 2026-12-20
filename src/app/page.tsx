import Link from "next/link";
import { ButtonLink } from "@/components/ui";
import { APP_NAME } from "@/lib/config";

const SEGMENTS = [
  {
    title: "Padaria e confeitaria",
    text: "Venda rápida no balcão, pão por quilo, ficha técnica com custo da receita, produção e estoque de insumos.",
  },
  {
    title: "Salão de beleza",
    text: "Agenda por profissional, histórico de cada cliente, aniversariantes no WhatsApp e faturamento por profissional.",
  },
  {
    title: "Barbearia",
    text: "Horários por barbeiro, combos de corte e barba, venda de produtos no mesmo caixa e relatórios do mês.",
  },
];

const FEATURES = [
  "PDV com leitor de código de barras, pagamento dividido e troco",
  "Caixa com abertura, sangria, suprimento e fechamento conferido",
  "Estoque com custo médio, inventário, compras e fornecedores",
  "Contas a pagar e receber, fluxo de caixa e relatórios com exportação",
  "NFC-e e NFS-e nacional com emissor próprio, sem tarifa por nota",
  "Equipe com papéis (dono, gerente, funcionário) e acesso pelo celular",
];

export default function Home() {
  return (
    <main className="flex-1 bg-slate-50">
      <header className="mx-auto flex max-w-6xl items-center justify-between px-4 py-5">
        <span className="text-xl font-bold text-emerald-700">{APP_NAME}</span>
        <nav className="flex gap-2">
          <ButtonLink href="/login" variant="secondary">
            Entrar
          </ButtonLink>
          <ButtonLink href="/cadastro">Criar conta</ButtonLink>
        </nav>
      </header>
      <section className="mx-auto max-w-4xl px-4 py-16 text-center">
        <h1 className="text-4xl font-bold tracking-tight text-slate-900 md:text-5xl">
          A gestão do seu negócio, simples e no mesmo lugar
        </h1>
        <p className="mx-auto mt-5 max-w-2xl text-lg text-slate-600">
          Vendas, caixa, estoque, agenda, financeiro e nota fiscal para padarias, salões de beleza, barbearias e pequenos
          comércios. O sistema se ajusta ao seu tipo de negócio no primeiro acesso.
        </p>
        <div className="mt-8 flex justify-center gap-3">
          <ButtonLink href="/cadastro" className="px-6 py-3 text-base">
            Começar agora
          </ButtonLink>
          <ButtonLink href="/login" variant="secondary" className="px-6 py-3 text-base">
            Já tenho conta
          </ButtonLink>
        </div>
      </section>
      <section className="mx-auto grid max-w-6xl gap-4 px-4 md:grid-cols-3">
        {SEGMENTS.map((s) => (
          <div key={s.title} className="rounded-lg border border-slate-200 bg-white p-6 shadow-sm">
            <h2 className="mb-2 font-semibold text-slate-900">{s.title}</h2>
            <p className="text-sm text-slate-600">{s.text}</p>
          </div>
        ))}
      </section>
      <section className="mx-auto max-w-4xl px-4 py-16">
        <h2 className="mb-6 text-center text-2xl font-semibold text-slate-900">Tudo o que o dia a dia pede</h2>
        <ul className="grid gap-3 md:grid-cols-2">
          {FEATURES.map((f) => (
            <li key={f} className="flex gap-2 text-slate-700">
              <span className="text-emerald-600">✓</span>
              {f}
            </li>
          ))}
        </ul>
      </section>
      <footer className="border-t border-slate-200 py-6 text-center text-sm text-slate-500">
        {APP_NAME} · <Link href="/login" className="hover:underline">Entrar</Link>
      </footer>
    </main>
  );
}
