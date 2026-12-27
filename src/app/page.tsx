import Link from "next/link";
import { ArrowRight, Banknote, Boxes, ChartColumn, FileText, ShoppingBasket, Users } from "lucide-react";
import { Brand } from "@/components/brand";
import { SampleReceipt } from "@/components/receipt";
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
  { icon: ShoppingBasket, title: "Venda no balcão", text: "PDV com leitor de código de barras, pagamento dividido e troco" },
  { icon: Banknote, title: "Caixa conferido", text: "Abertura, sangria, suprimento e fechamento com diferença apontada" },
  { icon: Boxes, title: "Estoque e compras", text: "Custo médio, inventário, pedidos e fornecedores" },
  { icon: ChartColumn, title: "Financeiro", text: "Contas a pagar e receber, fluxo de caixa e relatórios com exportação" },
  { icon: FileText, title: "Nota fiscal", text: "NFC-e e NFS-e nacional com emissor próprio, sem tarifa por nota" },
  { icon: Users, title: "Equipe", text: "Papéis de dono, gerente e funcionário, com acesso pelo celular" },
];

export default function Home() {
  return (
    <main className="flex-1 bg-slate-50">
      <div className="overflow-hidden bg-emerald-950 text-white">
        <header className="mx-auto flex max-w-6xl items-center justify-between gap-3 px-4 py-5">
          <Brand className="text-xl" markClassName="size-8" />
          <nav className="flex items-center gap-1 text-sm font-semibold sm:gap-3">
            <Link href="/login" className="rounded-md px-3 py-2 text-emerald-50/80 hover:bg-white/10 hover:text-white">
              Entrar
            </Link>
            <Link href="/cadastro" className="rounded-md bg-white/10 px-4 py-2 whitespace-nowrap hover:bg-white/20">
              Criar conta
            </Link>
          </nav>
        </header>
        <section className="mx-auto grid max-w-6xl items-center gap-12 px-4 pt-10 pb-20 lg:grid-cols-[1.25fr_1fr] lg:pt-16 lg:pb-28">
          <div className="page-enter">
            <h1 className="max-w-xl text-4xl leading-[1.08] font-bold md:text-6xl">A gestão do seu negócio, simples e no mesmo lugar</h1>
            <p className="mt-6 max-w-xl text-lg leading-relaxed text-emerald-50/75">
              Vendas, caixa, estoque, agenda, financeiro e nota fiscal para padarias, salões de beleza, barbearias e pequenos
              comércios. O sistema se ajusta ao seu tipo de negócio no primeiro acesso.
            </p>
            <div className="mt-8 flex flex-wrap items-center gap-3">
              <Link
                href="/cadastro"
                className="group inline-flex items-center gap-2 rounded-md bg-honey px-6 py-3 font-semibold text-emerald-950 hover:brightness-105 active:scale-[0.98]"
              >
                Começar agora
                <ArrowRight className="size-4 transition-transform group-hover:translate-x-1" aria-hidden />
              </Link>
              <Link href="/login" className="rounded-md px-5 py-3 font-semibold text-emerald-50/80 hover:bg-white/10 hover:text-white">
                Já tenho conta
              </Link>
            </div>
          </div>
          <SampleReceipt
            className="mx-auto w-full max-w-80 lg:rotate-2"
            title="Barbearia do Centro"
            lines={[
              { label: "Corte masculino", cents: 4500 },
              { label: "Barba", cents: 3000 },
              { label: "Pomada modeladora", cents: 3990 },
            ]}
          />
        </section>
      </div>

      <section className="mx-auto grid max-w-6xl gap-x-10 gap-y-8 px-4 py-16 md:grid-cols-3">
        {SEGMENTS.map((s) => (
          <div key={s.title} className="border-t-2 border-emerald-900 pt-4">
            <h2 className="mb-2 text-xl font-bold text-slate-900">{s.title}</h2>
            <p className="leading-relaxed text-slate-600">{s.text}</p>
          </div>
        ))}
      </section>

      <section className="border-y border-slate-200 bg-white">
        <div className="mx-auto max-w-6xl px-4 py-16">
          <h2 className="mb-10 text-3xl font-bold text-slate-900">Tudo o que o dia a dia pede</h2>
          <ul className="grid gap-x-10 gap-y-8 sm:grid-cols-2 lg:grid-cols-3">
            {FEATURES.map(({ icon: Icon, title, text }) => (
              <li key={title} className="flex gap-4">
                <Icon className="mt-0.5 size-6 shrink-0 text-emerald-600" aria-hidden />
                <div>
                  <h3 className="font-semibold text-slate-900">{title}</h3>
                  <p className="mt-1 text-slate-600">{text}</p>
                </div>
              </li>
            ))}
          </ul>
          <ButtonLink href="/cadastro" className="mt-12 px-6 py-3 text-base">
            Cadastrar minha empresa
          </ButtonLink>
        </div>
      </section>
      <footer className="py-8 text-center text-sm text-slate-500">
        {APP_NAME} ·{" "}
        <Link href="/login" className="hover:underline">
          Entrar
        </Link>
      </footer>
    </main>
  );
}
