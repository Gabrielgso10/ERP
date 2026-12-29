"use client";

import { useEffect, useId, useLayoutEffect, useMemo, useRef, useState, type KeyboardEvent } from "react";
import { ChevronDown, X } from "lucide-react";
import { filterOptions, normalizeText } from "@/lib/search";
import { Input, cx } from "./ui";

export type LookupKind = "clientes" | "produtos";
export type LookupOption = { id: string; name: string; phone?: string | null };
export type ComboOption = { id: string; name: string };

/** Quantas opções aparecem de uma vez: digitar mais letras encontra o resto. */
const SHOWN = 30;

type BaseProps<T extends ComboOption> = {
  /** Opção escolhida (null = nenhuma). */
  selected: T | null;
  onSelect: (option: T | null) => void;
  /** Com `name`, o id escolhido vai junto no formulário. */
  name?: string;
  id?: string;
  "aria-label"?: string;
  placeholder?: string;
  className?: string;
  disabled?: boolean;
};

/**
 * Campo de busca que substitui <select> com listas grandes: o navegador monta só as opções visíveis.
 * Segue o padrão combobox da WAI-ARIA: setas, Enter, Esc e Tab funcionam como em um select.
 */
function ComboboxBase<T extends ComboOption>({
  selected,
  onSelect,
  name,
  id,
  placeholder,
  className,
  disabled,
  options,
  loading,
  failed,
  onQuery,
  ...aria
}: BaseProps<T> & { options: T[]; loading?: boolean; failed?: boolean; onQuery: (query: string | null) => void }) {
  const listId = useId();
  const inputRef = useRef<HTMLInputElement>(null);
  const listRef = useRef<HTMLUListElement>(null);
  /** Texto digitado; nulo = mostrando a opção escolhida. */
  const [text, setText] = useState<string | null>(null);
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(0);

  function show() {
    if (open) return;
    setActive(0);
    setOpen(true);
    onQuery(text ?? "");
  }
  function hide() {
    setOpen(false);
    setText(null);
    onQuery(null);
  }
  function choose(option: T | null) {
    onSelect(option);
    hide();
  }

  // A lista fica na camada de cima (popover) para não ser cortada por tabelas com rolagem.
  useLayoutEffect(() => {
    const list = listRef.current;
    const input = inputRef.current;
    if (!open || !list || !input) return;
    list.showPopover?.();
    const place = () => {
      const r = input.getBoundingClientRect();
      const view = window.visualViewport;
      const bottom = (view?.offsetTop ?? 0) + (view?.height ?? window.innerHeight);
      const below = bottom - r.bottom - 12;
      const above = r.top - (view?.offsetTop ?? 0) - 12;
      const up = below < 180 && above > below;
      const width = Math.min(Math.max(r.width, 240), window.innerWidth - 16);
      list.style.width = `${width}px`;
      list.style.left = `${Math.max(8, Math.min(r.left, window.innerWidth - width - 8))}px`;
      list.style.maxHeight = `${Math.max(120, Math.min(320, up ? above : below))}px`;
      list.style.top = up ? "auto" : `${r.bottom + 4}px`;
      list.style.bottom = up ? `${window.innerHeight - r.top + 4}px` : "auto";
    };
    place();
    window.addEventListener("scroll", place, { capture: true, passive: true });
    window.addEventListener("resize", place);
    window.visualViewport?.addEventListener("resize", place);
    return () => {
      window.removeEventListener("scroll", place, { capture: true });
      window.removeEventListener("resize", place);
      window.visualViewport?.removeEventListener("resize", place);
    };
  }, [open]);

  const current = Math.min(active, Math.max(options.length - 1, 0));
  useEffect(() => {
    if (open) listRef.current?.children[current]?.scrollIntoView({ block: "nearest" });
  }, [open, current]);

  function onKeyDown(e: KeyboardEvent) {
    if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      e.preventDefault();
      if (!open) return show();
      const step = e.key === "ArrowDown" ? 1 : -1;
      setActive(options.length ? (current + step + options.length) % options.length : 0);
    } else if (e.key === "Enter") {
      // Enter escolhe a opção; não envia o formulário com a lista aberta.
      if (!open) return;
      e.preventDefault();
      if (options[current] && !loading) choose(options[current]);
    } else if (e.key === "Escape" && open) {
      e.preventDefault();
      e.stopPropagation();
      hide();
    }
  }

  return (
    <span className={cx("relative block", className)}>
      {/* Leitor de tela: avisa quantas opções há, sem precisar andar pela lista. */}
      <span role="status" className="sr-only">
        {!open ? "" : loading ? "Buscando" : failed ? "Sem conexão. Tente de novo." : options.length === 0 ? "Nada encontrado" : options.length === 1 ? "1 opção" : `${options.length} opções`}
      </span>
      {name && <input type="hidden" name={name} value={selected?.id ?? ""} />}
      <Input
        ref={inputRef}
        id={id}
        role="combobox"
        aria-expanded={open}
        aria-controls={listId}
        aria-autocomplete="list"
        aria-activedescendant={open && options[current] ? `${listId}-${current}` : undefined}
        autoComplete="off"
        autoCorrect="off"
        spellCheck={false}
        disabled={disabled}
        placeholder={placeholder}
        value={text ?? selected?.name ?? ""}
        onClick={show}
        onFocus={(e) => e.currentTarget.select()}
        onChange={(e) => {
          setText(e.target.value);
          setActive(0);
          setOpen(true);
          onQuery(e.target.value);
        }}
        onKeyDown={onKeyDown}
        onBlur={() => {
          // Apagou o texto e saiu: fica sem escolha. Texto que não virou escolha volta ao que era.
          if (text !== null && text.trim() === "" && selected) onSelect(null);
          hide();
        }}
        className="w-full pr-9"
        {...aria}
      />
      {selected && !disabled ? (
        <button
          type="button"
          tabIndex={-1}
          aria-label="Limpar escolha"
          onPointerDown={(e) => e.preventDefault()}
          onClick={() => {
            choose(null);
            inputRef.current?.focus();
          }}
          className="absolute inset-y-0 right-0 grid w-9 place-items-center text-slate-400 hover:text-red-600"
        >
          <X className="size-4" aria-hidden />
        </button>
      ) : (
        <ChevronDown className="pointer-events-none absolute top-1/2 right-3 size-4 -translate-y-1/2 text-slate-400" aria-hidden />
      )}
      {open && (
        <ul
          ref={listRef}
          id={listId}
          role="listbox"
          popover="manual"
          // Sem isto, tocar na lista tiraria o foco do campo e fecharia antes do clique.
          onPointerDown={(e) => e.preventDefault()}
          onMouseDown={(e) => e.preventDefault()}
          // Dentro de um <label>, o navegador repassa o clique ao campo, e a lista reabria logo depois da escolha.
          onClick={(e) => e.preventDefault()}
          className="fixed inset-auto z-50 m-0 overflow-y-auto overscroll-contain rounded-md border border-slate-300 bg-white p-1 text-sm text-slate-900 shadow-xl"
        >
          {options.map((o, i) => (
            <li
              key={o.id}
              id={`${listId}-${i}`}
              role="option"
              aria-selected={o.id === selected?.id}
              onClick={() => choose(o)}
              onPointerMove={() => i !== current && setActive(i)}
              className={cx("combo-option cursor-pointer rounded px-3 py-2", i === current && "bg-emerald-50 text-emerald-900", o.id === selected?.id && "font-semibold")}
            >
              {o.name}
            </li>
          ))}
          {options.length === 0 && (
            <li role="presentation" className="px-3 py-2 text-slate-500">
              {loading ? "Buscando..." : failed ? "Sem conexão. Tente de novo." : "Nada encontrado."}
            </li>
          )}
          {options.length >= SHOWN && (
            <li role="presentation" className="px-3 py-2 text-xs text-slate-500">
              Digite para encontrar os demais.
            </li>
          )}
        </ul>
      )}
    </span>
  );
}

/** Busca em uma lista que já está na tela (ex.: produtos do pedido de compra). */
export function Combobox<T extends ComboOption>({
  options,
  value,
  onChange,
  pinned,
  ...props
}: Omit<BaseProps<T>, "selected" | "onSelect"> & {
  options: T[];
  value: string;
  onChange: (id: string, option: T | null) => void;
  /** Opção sempre oferecida no topo, mesmo que não combine com o texto. */
  pinned?: T;
}) {
  const [query, setQuery] = useState<string | null>(null);
  const indexed = useSearchIndex(options);
  const shown = useMemo(() => {
    if (query === null) return [];
    const found = filterOptions(indexed, query, SHOWN).map((x) => x.option);
    return pinned ? [pinned, ...found] : found;
  }, [indexed, query, pinned]);
  const selected = useMemo(() => (pinned?.id === value ? pinned : (options.find((o) => o.id === value) ?? null)), [options, pinned, value]);
  return <ComboboxBase {...props} selected={selected} onSelect={(o) => onChange(o?.id ?? "", o)} options={shown} onQuery={setQuery} />;
}

/** O índice de busca é um só por lista, mesmo com vários campos na mesma tela. */
const indexes = new WeakMap<object, unknown>();
function useSearchIndex<T extends ComboOption>(options: T[]) {
  return useMemo(() => {
    let index = indexes.get(options) as { searchName: string; option: T }[] | undefined;
    if (!index) {
      index = options.map((option) => ({ searchName: normalizeText(option.name), option }));
      indexes.set(options, index);
    }
    return index;
  }, [options]);
}

/** Busca no servidor: a tela não carrega o cadastro inteiro. */
export function Lookup({ kind, ...props }: BaseProps<LookupOption> & { kind: LookupKind }) {
  const [query, setQuery] = useState<string | null>(null);
  const [result, setResult] = useState<{ query: string; options: LookupOption[]; failed?: boolean } | null>(null);

  useEffect(() => {
    if (query === null) return;
    const abort = new AbortController();
    const timer = setTimeout(
      async () => {
        try {
          const res = await fetch(`/busca/${kind}?q=${encodeURIComponent(query)}`, { signal: abort.signal });
          if (!res.ok) throw new Error(String(res.status));
          setResult({ query, options: await res.json() });
        } catch {
          if (!abort.signal.aborted) setResult({ query, options: [], failed: true });
        }
      },
      query ? 180 : 0,
    );
    return () => {
      clearTimeout(timer);
      abort.abort();
    };
  }, [kind, query]);

  const fresh = result !== null && result.query === query;
  // Enquanto a resposta nova não chega, a lista fica vazia: Enter nunca escolhe um resultado antigo.
  return (
    <ComboboxBase {...props} options={fresh ? result.options : []} loading={!fresh} failed={fresh && result.failed} onQuery={setQuery} />
  );
}

/** Versão para formulários simples: guarda a escolha sozinha e envia o id em `name`. */
export function LookupField({ initial, ...props }: Omit<BaseProps<LookupOption>, "selected" | "onSelect"> & { kind: LookupKind; initial?: LookupOption | null }) {
  const [selected, setSelected] = useState<LookupOption | null>(initial ?? null);
  return <Lookup {...props} selected={selected} onSelect={setSelected} />;
}
