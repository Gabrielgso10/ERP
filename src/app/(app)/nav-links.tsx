"use client";

import Link, { useLinkStatus } from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import {
  Banknote,
  Boxes,
  CalendarDays,
  ChartColumn,
  Circle,
  ClipboardList,
  Contact,
  CookingPot,
  FileText,
  HandCoins,
  LayoutDashboard,
  LoaderCircle,
  Menu,
  Package,
  Receipt,
  Settings,
  ShoppingBasket,
  Sparkles,
  Truck,
  Users,
  UserRoundCog,
  Wallet,
  X,
  type LucideIcon,
} from "lucide-react";
import { cx } from "@/components/ui";

type Group = { group: string; label: string; items: { href: string; label: string }[] };

const ICONS: Record<string, LucideIcon> = {
  "/painel": LayoutDashboard,
  "/agenda": CalendarDays,
  "/pdv": ShoppingBasket,
  "/vendas": Receipt,
  "/caixa": Banknote,
  "/crediario": HandCoins,
  "/produtos": Package,
  "/clientes": Users,
  "/servicos": Sparkles,
  "/profissionais": Contact,
  "/producao": CookingPot,
  "/estoque": Boxes,
  "/compras": ClipboardList,
  "/fornecedores": Truck,
  "/financeiro": Wallet,
  "/relatorios": ChartColumn,
  "/notas": FileText,
  "/equipe": UserRoundCog,
  "/configuracoes": Settings,
};

function isActive(pathname: string, href: string) {
  return pathname === href || pathname.startsWith(href + "/");
}

/** Ícone do item; vira um indicador de carregamento se a tela demorar a abrir. */
function ItemIcon({ icon: Icon }: { icon: LucideIcon }) {
  const { pending } = useLinkStatus();
  return pending ? (
    <LoaderCircle className="size-4 shrink-0 animate-spin text-honey" aria-hidden />
  ) : (
    <Icon className="size-4 shrink-0 opacity-80" aria-hidden />
  );
}

function Links({ groups, visible, onNavigate }: { groups: Group[]; visible?: boolean; onNavigate?: () => void }) {
  const pathname = usePathname();
  const navRef = useRef<HTMLElement>(null);
  const markerRef = useRef<HTMLSpanElement>(null);

  // A marca do item ativo desliza de um item para o outro.
  useLayoutEffect(() => {
    const marker = markerRef.current;
    const link = navRef.current?.querySelector<HTMLElement>("[aria-current=page]");
    if (!marker) return;
    marker.style.opacity = link ? "1" : "0";
    // Gaveta fechada não tem medidas; mede de novo quando abre.
    if (!link?.offsetHeight) return;
    marker.style.translate = `0 ${link.offsetTop + 6}px`;
    marker.style.height = `${link.offsetHeight - 12}px`;
    link.scrollIntoView({ block: "nearest" });
  }, [pathname, groups, visible]);

  return (
    <nav ref={navRef} className="relative flex flex-col gap-4 px-3 pb-4" aria-label="Menu principal">
      <span
        ref={markerRef}
        aria-hidden
        className="absolute top-0 left-0 w-1 rounded-r-full bg-honey opacity-0 transition-[translate,height,opacity] duration-300 ease-out"
      />
      {groups.map((g) => (
        <div key={g.group}>
          <p className="px-3 pb-1 text-xs font-medium text-emerald-100/70">{g.label}</p>
          <div className="flex flex-col gap-0.5">
            {g.items.map((item) => {
              const active = isActive(pathname, item.href);
              return (
                <Link
                  key={item.href}
                  href={item.href}
                  onClick={onNavigate}
                  aria-current={active ? "page" : undefined}
                  className={cx(
                    "tap flex items-center gap-3 rounded-md px-3 py-1.5 text-sm whitespace-nowrap",
                    active ? "bg-white/10 font-semibold text-white" : "text-emerald-50/75 hover:bg-white/5 hover:text-white",
                  )}
                >
                  <ItemIcon icon={ICONS[item.href] ?? Circle} />
                  {item.label}
                </Link>
              );
            })}
          </div>
        </div>
      ))}
    </nav>
  );
}

/** Largura em que o menu lateral aparece (breakpoint `lg`) e a gaveta deixa de existir. */
const DESKTOP = "(min-width: 64rem)";

/**
 * Menu lateral no computador e gaveta no celular e no tablet em pé (botão Menu no topo).
 * A gaveta é um <dialog> nativo: o navegador prende o Tab nela, desativa a tela de trás, fecha com
 * Esc e devolve o foco ao botão. `header` e `footer` vêm do servidor (nome da empresa, usuário, sair).
 */
export function AppNav({ groups, header, footer }: { groups: Group[]; header: ReactNode; footer: ReactNode }) {
  const drawerRef = useRef<HTMLDialogElement>(null);
  const [open, setOpen] = useState(false);
  const close = () => drawerRef.current?.close();

  // Girou o aparelho e o menu lateral apareceu: uma gaveta invisível não pode continuar travando a tela.
  useEffect(() => {
    const desktop = window.matchMedia(DESKTOP);
    const onChange = () => desktop.matches && drawerRef.current?.close();
    desktop.addEventListener("change", onChange);
    return () => desktop.removeEventListener("change", onChange);
  }, []);

  return (
    <>
      {/* Celular: barra no topo */}
      <div className="sticky top-0 z-30 [@media(max-height:30rem)]:static flex items-center justify-between bg-emerald-950 px-4 py-3 text-white lg:hidden print:hidden">
        {header}
        <button
          type="button"
          onClick={() => {
            drawerRef.current?.showModal();
            setOpen(true);
          }}
          className="flex items-center gap-2 rounded-md bg-white/10 px-3 py-2 text-sm font-medium active:scale-95"
          aria-label="Abrir menu"
          aria-haspopup="dialog"
          aria-expanded={open}
        >
          <Menu className="size-4" aria-hidden /> Menu
        </button>
      </div>
      <dialog
        ref={drawerRef}
        aria-label="Menu"
        onClose={() => setOpen(false)}
        onClick={(e) => e.target === e.currentTarget && close()}
        className="drawer-dialog m-0 h-dvh max-h-none w-72 max-w-[85%] bg-emerald-950 p-0 text-white shadow-xl lg:hidden print:hidden"
      >
        <div className="flex min-h-full flex-col">
          <div className="flex items-center justify-between p-4">
            {header}
            <button type="button" onClick={close} className="rounded-md p-2 text-emerald-50/75 hover:bg-white/10 hover:text-white" aria-label="Fechar menu">
              <X className="size-5" aria-hidden />
            </button>
          </div>
          <Links groups={groups} visible={open} onNavigate={close} />
          <div className="mt-auto">{footer}</div>
        </div>
      </dialog>
      {/* Computador: menu lateral fixo */}
      {/* Só a lista rola: o rodapé (Minha conta, Sair) fica sempre visível, mesmo em telas baixas. */}
      <aside className="sticky top-0 hidden h-screen w-60 shrink-0 flex-col bg-emerald-950 text-white lg:flex print:hidden">
        <div className="shrink-0 px-6 pt-5 pb-4">{header}</div>
        <div className="min-h-0 flex-1 overflow-y-auto [scrollbar-color:rgb(255_255_255/0.2)_transparent] [scrollbar-width:thin]">
          <Links groups={groups} />
        </div>
        <div className="shrink-0">{footer}</div>
      </aside>
    </>
  );
}
