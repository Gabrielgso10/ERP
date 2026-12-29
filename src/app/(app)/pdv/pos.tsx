"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useEffectEvent, useMemo, useRef, useState, useTransition, type KeyboardEvent as ReactKeyboardEvent } from "react";
import { flushSync } from "react-dom";
import { ScanBarcode, X } from "lucide-react";
import { Button, Card, FormMessage, Input, Select, cx } from "@/components/ui";
import { Lookup, type LookupOption } from "@/components/combobox";
import { Qty } from "@/components/quantity";
import { getDeviceSettings } from "@/components/device-settings";
import { useReceiptPrinter } from "@/components/receipt-printer";
import { errorBeep, useScanner } from "@/components/use-scanner";
import { normalizeText } from "@/lib/search";
import { formatMoney, parseMoneyToCents, parseQuantity } from "@/lib/format";
import {
  CREDIT_METHOD,
  PAYMENT_METHODS,
  SALE_METHODS,
  computeTotals,
  creditAmount,
  validateSale,
  type PaymentMethodValue,
} from "@/lib/sales";
import { validateCredit, type CreditTerms } from "@/lib/credit";
import { CartItems } from "./cart-items";
import { POS_KEYS } from "@/lib/pos-shortcuts";
import { findByCode, readScan, splitQuantity } from "@/lib/scanner";
import { loadReceipt } from "../vendas/receipt-action";
import { CreditPanel, defaultCredit } from "./credit-panel";
import { finalizeSale, resolveSaleRequestAction, type FinalizeResult } from "./actions";
import type { SaleInput } from "@/lib/sales";

/**
 * Guarda no aparelho só as chaves das tentativas em andamento (nada da venda, nada pessoal), por empresa e
 * pessoa: quem troca de operador no meio não apaga nem herda a pendência de quem começou a venda. Cada
 * tentativa tem a sua entrada (o valor é só a hora), então duas abas da mesma pessoa nunca substituem nem
 * apagam a pendência uma da outra. A entrada é gravada antes do envio e só sai com o desfecho dela.
 */
const PENDING_PREFIX = "erp.pdv.tentativa:";
function pendingKey(operator: string, requestId: string) {
  return `${PENDING_PREFIX}${operator}:${requestId}`;
}
function addPending(operator: string, requestId: string) {
  try {
    localStorage.setItem(pendingKey(operator, requestId), String(Date.now()));
  } catch {
    // Navegação privada sem armazenamento: a conferência vale só enquanto a página estiver aberta.
  }
}
function removePending(operator: string, requestId: string) {
  try {
    localStorage.removeItem(pendingKey(operator, requestId));
  } catch {
    // idem
  }
}
function listPending(operator: string): { requestId: string; at: number }[] {
  try {
    const prefix = `${PENDING_PREFIX}${operator}:`;
    return Object.keys(localStorage)
      .filter((k) => k.startsWith(prefix))
      .map((k) => ({ requestId: k.slice(prefix.length), at: Number(localStorage.getItem(k)) || 0 }));
  } catch {
    return [];
  }
}
/**
 * Rascunho da venda avulsa desta aba (sessionStorage: some ao fechar a aba e não passa para outras abas), por
 * empresa e pessoa, para um F5 ou uma queda da página não perder o carrinho. Guarda só itens, quantidades,
 * preços mostrados, desconto, pagamentos e profissional: nada de cliente nem observação (podem ter dado
 * pessoal), só a marca de que estavam preenchidos para avisar. `sentAs` é a chave da tentativa já enviada:
 * se ela foi gravada, o rascunho é descartado em vez de virar uma segunda venda.
 */
type Draft = {
  v: 1;
  cart: CartLine[];
  professionalId: string;
  discount: string;
  payments: PaymentLine[];
  /** Ausente em rascunho gravado antes do crediário. */
  creditTerms?: CreditTerms;
  hadCustomer: boolean;
  hadNotes: boolean;
  sentAs: string | null;
  /** Chave de repetição deste carrinho, criada junto com ele: duas abas com o mesmo rascunho (aba duplicada)
   *  mandam a mesma chave, e o servidor grava uma venda só. */
  requestId: string | null;
};
const draftKey = (operator: string) => `erp.pdv.carrinho:${operator}`;
function readDraft(operator: string): Draft | null {
  try {
    const d = JSON.parse(sessionStorage.getItem(draftKey(operator)) ?? "null") as Draft | null;
    return d?.v === 1 && Array.isArray(d.cart) && Array.isArray(d.payments) ? d : null;
  } catch {
    return null;
  }
}
function writeDraft(operator: string, draft: Draft | null) {
  try {
    if (draft) sessionStorage.setItem(draftKey(operator), JSON.stringify(draft));
    else sessionStorage.removeItem(draftKey(operator));
  } catch {
    // Sem armazenamento: o carrinho vale só enquanto a página estiver aberta.
  }
}

/** Tentativa muito recente pode ser de outra aba ainda enviando: espera um pouco antes de conferir. */
const PENDING_GRACE_MS = 8000;

/** UUID v4. `crypto.randomUUID` só existe em HTTPS ou localhost; na rede local por http usamos getRandomValues. */
function newRequestId(): string {
  if (typeof crypto.randomUUID === "function") return crypto.randomUUID();
  const b = crypto.getRandomValues(new Uint8Array(16));
  b[6] = (b[6] & 0x0f) | 0x40;
  b[8] = (b[8] & 0x3f) | 0x80;
  const h = [...b].map((x) => x.toString(16).padStart(2, "0")).join("");
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`;
}

export type PosProduct = {
  id: string;
  name: string;
  unit: string;
  priceCents: number;
  stockQty: number;
  barcode: string | null;
  sku: string | null;
};
export type PosService = { id: string; name: string; priceCents: number; durationMin: number };
export type PosProfessional = { id: string; name: string };
/** Agendamento sendo cobrado (vem da agenda do salão/barbearia). */
export type PosAppointment = {
  id: string;
  label: string;
  customer: { id: string; name: string } | null;
  professionalId: string | null;
  serviceIds: string[];
};

type CatalogItem = {
  key: string;
  kind: "product" | "service";
  id: string;
  name: string;
  unit: string;
  priceCents: number;
  stockQty: number | null;
  searchName: string;
  codes: string[];
};

export type CartLine = { key: string; kind: "product" | "service"; id: string; name: string; unit: string; priceCents: number; qty: string };
type PaymentLine = { method: PaymentMethodValue; amount: string };

const qtyToNumber = (q: string) => Number(parseQuantity(q) ?? 0);

/** Resultados da busca mostrados de cada vez; os demais vêm em "Mostrar mais". */
const RESULTS_STEP = 24;

/** Põe o cursor no campo com o conteúdo selecionado: digitar já substitui. */
function focusField(el: HTMLInputElement | null | undefined) {
  el?.focus();
  el?.select();
}

/** Dica da tecla de atalho, só onde há mouse (sinal de que também há teclado). */
function KeyHint({ children }: { children: string }) {
  return (
    <kbd aria-hidden className="ml-1.5 hidden rounded border border-current px-1 font-sans text-[10px] font-medium opacity-60 [@media(any-pointer:fine)]:inline">
      {children}
    </kbd>
  );
}

export function Pos({
  products,
  loadingProducts = false,
  productsFailed = false,
  services,
  professionals = [],
  servicesFirst,
  appointment = null,
  notice = null,
  credit = false,
  operator,
}: {
  products: PosProduct[];
  /** Só os primeiros produtos chegaram: o restante ainda está a caminho. */
  loadingProducts?: boolean;
  /** O restante (ou a atualização da lista) não chegou: a pessoa pode tentar de novo. */
  productsFailed?: boolean;
  services: PosService[];
  professionals?: PosProfessional[];
  servicesFirst: boolean;
  appointment?: PosAppointment | null;
  notice?: string | null;
  /** Pode vender no crediário (módulo ligado e acesso da pessoa). */
  credit?: boolean;
  /** Empresa e pessoa logada: separa a tentativa pendente de cada operador no mesmo aparelho. */
  operator: string;
}) {
  const catalog = useMemo<CatalogItem[]>(() => {
    const ps: CatalogItem[] = products.map((p) => ({
      key: `p:${p.id}`,
      kind: "product",
      id: p.id,
      name: p.name,
      searchName: normalizeText(p.name),
      unit: p.unit,
      priceCents: p.priceCents,
      stockQty: p.stockQty,
      codes: [p.barcode, p.sku].filter((c): c is string => !!c).map((c) => c.toLowerCase()),
    }));
    const ss: CatalogItem[] = services.map((s) => ({
      key: `s:${s.id}`,
      kind: "service",
      id: s.id,
      name: s.name,
      searchName: normalizeText(s.name),
      unit: "UN",
      priceCents: s.priceCents,
      stockQty: null,
      codes: [],
    }));
    return servicesFirst ? [...ss, ...ps] : [...ps, ...ss];
  }, [products, services, servicesFirst]);

  const [search, setSearch] = useState("");
  const initialCart = (): CartLine[] =>
    (appointment?.serviceIds ?? []).flatMap((id) => {
      const sv = services.find((x) => x.id === id);
      return sv ? [{ key: `s:${sv.id}`, kind: "service" as const, id: sv.id, name: sv.name, unit: "UN", priceCents: sv.priceCents, qty: "1" }] : [];
    });
  const [linked, setLinked] = useState<PosAppointment | null>(appointment);
  const [cart, setCart] = useState<CartLine[]>(initialCart);
  const [customer, setCustomer] = useState<LookupOption | null>(appointment?.customer ?? null);
  const [professionalId, setProfessionalId] = useState(appointment?.professionalId ?? "");
  const [discount, setDiscount] = useState("");
  const [payments, setPayments] = useState<PaymentLine[]>([]);
  const [creditTerms, setCreditTerms] = useState<CreditTerms>(defaultCredit);
  const [notes, setNotes] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<Extract<FinalizeResult, { ok: true }> | null>(null);
  const [pending, start] = useTransition();
  const router = useRouter();
  const searchRef = useRef<HTMLInputElement>(null);

  const resultsRef = useRef<HTMLDivElement>(null);
  const submitting = useRef(false);
  /**
   * Tentativa que ficou sem resposta (a rede caiu): a venda pode ou não ter sido gravada. Enquanto ela não
   * for conferida, o PDV não aceita outra venda; conferir reenvia exatamente o mesmo pedido, com a mesma
   * chave, e o servidor devolve a venda gravada em vez de gravar outra. Só a chave vai para o aparelho
   * (localStorage), para conferir depois de recarregar; o conteúdo da venda, não.
   */
  const [uncertain, setUncertain] = useState<{ key: string; requestId: string; input: SaleInput } | null>(null);
  /** Tentativa sem resposta de antes de recarregar: só a chave, sem o pedido. Bloqueia vender até ter desfecho. */
  const [orphans, setOrphans] = useState<{ requestId: string; checking: boolean }[]>([]);
  const orphan = orphans[0] ?? null;
  const [recovered, setRecovered] = useState<{ text: string; href?: string }[]>([]);
  const searchWaiting = useRef(false);
  // Leituras à espera da lista completa. A referência decide (vale já no próximo evento); o número é só para a tela.
  const queuedScans = useRef<{ code: string; qty: string }[]>([]);
  const [queuedCount, setQueuedCount] = useState(0);
  const focusPayment = useRef<number | null>(null);
  const printer = useReceiptPrinter();
  /** Só grava o rascunho depois de tentar recuperá-lo, para a primeira renderização (vazia) não apagá-lo. */
  const draftReady = useRef(false);
  /** Chave da tentativa enviada com o carrinho atual (vai junto no rascunho). */
  const sentAs = useRef<string | null>(null);
  /** Chave de repetição do carrinho atual: nasce com o carrinho e só muda com venda nova ou chave descartada. */
  const cartId = useRef<string | null>(null);
  /** Indicadores (sem o conteúdo) de cliente e observação que se perderam ao recuperar o carrinho. */
  const lost = useRef({ customer: false, notes: false });
  /** Chave do carrinho recuperado que está sendo conferida: carrinho travado enquanto isso. */
  const [checkingDraft, setCheckingDraft] = useState<string | null>(null);

  // O leitor e a busca por nome compartilham o prefixo de quantidade.
  const { qty: searchQty, term } = splitQuantity(search);
  const matches = useMemo(() => {
    if (!term) return [];
    const nameTerm = normalizeText(term);
    // O nome (ou código) digitado inteiro vem primeiro, depois o que começa com ele: "café" não some atrás dos "blend de café".
    const rank = (c: CatalogItem) => (c.searchName === nameTerm || c.codes.includes(term) ? 0 : nameTerm && c.searchName.startsWith(nameTerm) ? 1 : 2);
    return catalog
      .filter((c) => (nameTerm && c.searchName.includes(nameTerm)) || c.codes.some((code) => code.includes(term)))
      .map((item) => ({ item, rank: rank(item) }))
      .sort((x, y) => x.rank - y.rank)
      .map((x) => x.item);
  }, [catalog, term]);
  /** Quantos resultados estão à mostra, para o termo em que se pediu mais: outro termo volta ao começo. */
  const [expanded, setExpanded] = useState({ term: "", count: RESULTS_STEP });
  const results = matches.slice(0, expanded.term === term ? expanded.count : RESULTS_STEP);
  const hidden = matches.length - results.length;
  function showMore() {
    const first = results.length;
    flushSync(() => setExpanded({ term, count: first + RESULTS_STEP }));
    resultsRef.current?.querySelectorAll("button")[first]?.focus();
  }

  function add(item: CatalogItem, qty = "1") {
    // A venda já foi enviada (ou o carrinho recuperado está em conferência): o que entrasse agora sumiria junto.
    if (submitting.current) return errorBeep();
    if (checkingDraft) {
      errorBeep();
      return setError("Aguarde a conferência da venda anterior antes de incluir itens.");
    }
    setError(null);
    setCart((prev) => {
      const found = prev.find((l) => l.key === item.key);
      if (found) {
        return prev.map((l) =>
          l.key === item.key ? { ...l, qty: String(qtyToNumber(l.qty) + qtyToNumber(qty)).replace(".", ",") } : l,
        );
      }
      return [...prev, { key: item.key, kind: item.kind, id: item.id, name: item.name, unit: item.unit, priceCents: item.priceCents, qty }];
    });
    setSearch("");
    searchRef.current?.focus();
  }

  function onSearchEnter() {
    if (!term || submitting.current) return;
    const exact = findByCode(catalog, term, (c) => c.codes);
    if (exact) return add(exact, searchQty);
    if (matches.length === 1 && !loadingProducts) return add(matches[0], searchQty);
    if (loadingProducts) {
      searchWaiting.current = true;
      return;
    }
    setError(matches.length === 0 ? "Nenhum item encontrado." : "Mais de um item encontrado: clique no item desejado.");
  }

  function addScanned(code: string, qty: string) {
    const item = findByCode(catalog, code, (c) => c.codes);
    if (item) {
      add(item, qty);
      return true;
    }
    errorBeep();
    setSearch("");
    setError(`Código ${code} não está cadastrado ou não está à venda.`);
    return false;
  }

  function dropQueuedScans() {
    queuedScans.current = [];
    searchWaiting.current = false;
    setQueuedCount(0);
  }

  // O que foi lido ou procurado antes de a lista terminar de chegar é resolvido assim que ela chega.
  // Não corre risco de cair em outra venda: com leitura pendente a venda não fecha, e limpar descarta as leituras.
  const onProductsLoaded = useEffectEvent(() => {
    const scans = queuedScans.current;
    const searching = searchWaiting.current;
    dropQueuedScans();
    const unknown = scans.filter(({ code, qty }) => !addScanned(code, qty)).map((x) => x.code);
    if (searching) onSearchEnter();
    // Por último: a leitura seguinte que deu certo não pode esconder a que falhou.
    if (unknown.length) setError(`Não está cadastrado ou não está à venda: ${unknown.join(", ")}.`);
  });
  useEffect(() => {
    if (loadingProducts) return;
    const timer = setTimeout(() => onProductsLoaded(), 0);
    return () => clearTimeout(timer);
  }, [loadingProducts]);

  // O leitor funciona em qualquer ponto da tela, até na venda concluída (começa a próxima).
  useScanner((code, { field, before }) => {
    if (submitting.current) {
      errorBeep();
      return;
    }
    const read = readScan(field === searchRef.current ? before : "", code);
    const known = findByCode(catalog, read.term, (c) => c.codes);
    if (done && (known || loadingProducts)) reset();
    if (known || !loadingProducts) return void addScanned(read.term, read.qty);
    queuedScans.current.push({ code: read.term, qty: read.qty });
    setQueuedCount(queuedScans.current.length);
  });

  const lines = cart.map((l) => ({ quantity: parseQuantity(l.qty) ?? "0", unitPriceCents: l.priceCents }));
  const discountCents = parseMoneyToCents(discount) ?? 0;
  const paymentInputs = payments.map((p) => ({ method: p.method, amountCents: parseMoneyToCents(p.amount) ?? 0 }));
  const totals = computeTotals(lines, discountCents, paymentInputs);
  const creditCents = creditAmount(paymentInputs);
  const onCredit = payments.some((p) => p.method === CREDIT_METHOD);
  const methods = credit ? SALE_METHODS : PAYMENT_METHODS;

  // Pagamento escolhido pelo teclado: o valor já fica selecionado para digitar quanto o cliente deu.
  useEffect(() => {
    if (focusPayment.current == null) return;
    // Este efeito também pode rodar atrasado, pela venda anterior: o pedido vale até a linha nova aparecer.
    const input = document.querySelectorAll<HTMLInputElement>("#pdv-pagamento input")[focusPayment.current];
    if (!input) return;
    focusPayment.current = null;
    focusField(input);
  }, [payments.length]);

  function payByKey(method: PaymentMethodValue) {
    if (cart.length === 0) return;
    if (totals.remainingCents > 0) {
      focusPayment.current = payments.length;
      quickPay(method);
      return;
    }
    const i = payments.findIndex((p) => p.method === method);
    focusField(document.querySelectorAll<HTMLInputElement>("#pdv-pagamento input")[i]);
  }

  function printReceipt(saleId: string) {
    return printer.print(() => loadReceipt(saleId));
  }

  function quickPay(method: PaymentMethodValue) {
    const already = paymentInputs.reduce((s, p) => s + p.amountCents, 0);
    const amount = Math.max(totals.totalCents - already, 0);
    setPayments((prev) => [...prev, { method, amount: (amount / 100).toFixed(2).replace(".", ",") }]);
  }

  function reset() {
    dropQueuedScans();
    sentAs.current = null;
    cartId.current = null;
    lost.current = { customer: false, notes: false };
    // Um "3*" esquecido na busca multiplicaria a primeira leitura da próxima venda.
    setSearch("");
    setLinked(null);
    setCart([]);
    setCustomer(null);
    setProfessionalId("");
    setDiscount("");
    setPayments([]);
    setCreditTerms(defaultCredit());
    setNotes("");
    setError(null);
    setDone(null);
    setRecovered([]);
    printer.reset();
    focusPayment.current = null;
    // Depois de uma venda o campo de busca é montado de novo e já nasce com o cursor (autoFocus).
    searchRef.current?.focus();
  }

  /** O preço mudou no cadastro com a venda aberta: mostra o novo no carrinho e espera nova confirmação. */
  function showNewPrices(prices: { kind: "product" | "service"; id: string; name: string; priceCents: number }[]) {
    const current = new Map(prices.map((p) => [`${p.kind === "product" ? "p" : "s"}:${p.id}`, p.priceCents]));
    const changes = prices.map((p) => {
      const old = cart.find((l) => l.kind === p.kind && l.id === p.id);
      return `${p.name}${old ? ` de ${formatMoney(old.priceCents)}` : ""} para ${formatMoney(p.priceCents)}`;
    });
    setCart((prev) => prev.map((l) => ({ ...l, priceCents: current.get(l.key) ?? l.priceCents })));
    errorBeep();
    setError(`A venda não foi registrada: o preço mudou no cadastro (${changes.join("; ")}). Confira o total e o pagamento e finalize de novo.`);
    router.refresh();
  }

  function finish() {
    if (submitting.current) return;
    if (queuedScans.current.length || searchWaiting.current) {
      errorBeep();
      return setError("Ainda falta conferir o que foi lido ou digitado. Espere os produtos terminarem de carregar ou use Limpar para começar de novo.");
    }
    if (discount.trim() && parseMoneyToCents(discount) == null) return setError("Desconto inválido.");
    if (payments.some((p) => parseMoneyToCents(p.amount) == null)) return setError("Valor de pagamento inválido.");
    if (cart.some((l) => parseQuantity(l.qty) == null)) return setError("Quantidade inválida.");
    const err = validateSale(lines, discountCents, paymentInputs);
    if (err) return setError(err);
    const creditProblem = creditCents > 0 ? validateCredit(creditCents, creditTerms, customer?.id) : null;
    if (creditProblem) return setError(creditProblem);
    setError(null);
    submitting.current = true;
    const input = {
      items: cart.map((l) => ({ kind: l.kind, id: l.id, quantity: parseQuantity(l.qty)!, shownPriceCents: l.priceCents })),
      customerId: customer?.id ?? null,
      appointmentId: linked?.id ?? null,
      professionalId: professionalId || null,
      discountCents,
      payments: paymentInputs,
      ...(creditCents > 0 ? { credit: creditTerms } : {}),
      notes,
    };
    const key = JSON.stringify(input);
    if (orphan) {
      submitting.current = false;
      errorBeep();
      return setError("Ainda não deu para saber se a venda anterior foi registrada. Toque em “Conferir a venda anterior” antes de fazer outra.");
    }
    if (uncertain && uncertain.key !== key) {
      submitting.current = false;
      errorBeep();
      return setError("A venda anterior ficou sem resposta. Toque em “Conferir a venda anterior” antes de mudar ou começar outra venda.");
    }
    send(uncertain ?? { key, requestId: (cartId.current ??= newRequestId()), input });
  }

  /** Confere a tentativa sem resposta: reenvia o mesmo pedido, com a mesma chave. */
  function confirmUncertain() {
    if (orphans.length) return resolveAllOrphans();
    if (!uncertain || submitting.current) return;
    submitting.current = true;
    setError(null);
    send(uncertain);
  }

  /**
   * Desfecho definitivo de uma tentativa de que só sobrou a chave: ou a venda foi gravada, ou o servidor
   * descarta a chave de vez (se o pedido original ainda chegar, é recusado). Sem resposta, continua pendente.
   */
  function markOrphan(requestId: string, checking: boolean) {
    setOrphans((list) =>
      list.some((o) => o.requestId === requestId)
        ? list.map((o) => (o.requestId === requestId ? { requestId, checking } : o))
        : [...list, { requestId, checking }],
    );
  }

  /** Confere todas as tentativas pendentes, cada uma com o seu desfecho. */
  function resolveAllOrphans() {
    for (const o of orphans) if (!o.checking) resolveOrphan(o.requestId);
  }

  function resolveOrphan(requestId: string) {
    markOrphan(requestId, true);
    setError(null);
    resolveSaleRequestAction(requestId).then(
      (r) => {
        if (r.state === "negado") {
          markOrphan(requestId, false);
          return setError(r.message);
        }
        // Desfecho desta tentativa: sai só ela; as outras pendências continuam como estão.
        setOrphans((list) => list.filter((o) => o.requestId !== requestId));
        // Chave de outra pessoa (aparelho compartilhado): não é desta sessão; não mexe na dela.
        if (r.state === "alheia") return;
        removePending(operator, requestId);
        if (r.state === "registrada") dropSentDraft(requestId);
        else if (sentAs.current === requestId) {
          // Descartada: esta chave não serve mais; o carrinho ganha outra para a venda refeita.
          sentAs.current = null;
          if (cartId.current === requestId) cartId.current = null;
        }
        setCheckingDraft((id) => (id === requestId ? null : id));
        const note =
          r.state === "descartada"
            ? { text: "Uma venda que tinha ficado sem resposta não chegou a ser registrada. Se for o caso, faça a venda de novo." }
            : r.canceled
              ? { text: `A venda nº ${r.number}, que tinha ficado sem resposta, foi registrada e depois cancelada.`, href: `/vendas/${r.id}` }
              : { text: `A venda nº ${r.number}, que tinha ficado sem resposta, foi registrada. Não registre de novo.`, href: `/vendas/${r.id}` };
        setRecovered((list) => [...list, note]);
      },
      () => {
        markOrphan(requestId, false);
        errorBeep();
        setError("Sem conexão para conferir a venda anterior. Confira a internet e toque em “Conferir a venda anterior”.");
      },
    );
  }
  const resolveOnOpen = useEffectEvent((requestId: string) => resolveOrphan(requestId));
  const holdOnOpen = useEffectEvent((ids: string[]) => setOrphans((list) => [...list, ...ids.filter((id) => !list.some((o) => o.requestId === id)).map((requestId) => ({ requestId, checking: true }))]));

  function send(attempt: { key: string; requestId: string; input: SaleInput }) {
    start(async () => {
      let res: FinalizeResult;
      // Gravada antes do envio: se a página recarregar no meio, a próxima abertura confere esta chave.
      addPending(operator, attempt.requestId);
      sentAs.current = attempt.requestId;
      writeDraft(operator, draftNow());
      try {
        res = await finalizeSale({ ...attempt.input, requestId: attempt.requestId });
      } catch {
        // Sem resposta (rede caiu, servidor reiniciou): a venda pode ou não ter sido gravada. A tentativa
        // fica guardada como está, e só ela pode ser reenviada até ter um desfecho.
        setUncertain(attempt);
        errorBeep();
        setError("Sem resposta do servidor: não dá para saber se a venda foi registrada. Confira a conexão e toque em “Conferir a venda anterior”. Se ela já tiver sido registrada, não será repetida.");
        return;
      } finally {
        submitting.current = false;
      }
      // O servidor respondeu: a tentativa tem desfecho (gravada, recusada ou cancelada depois).
      setUncertain(null);
      removePending(operator, attempt.requestId);
      sentAs.current = null;
      // Chave sem volta (descartada, ou venda dela cancelada): o carrinho ganha outra para uma venda refeita.
      if (!res.ok && res.settled && cartId.current === attempt.requestId) cartId.current = null;
      if (!res.ok) return res.prices ? showNewPrices(res.prices) : setError(res.message);
      setDone(res);
      // Estoque novo e telas já visitadas são atualizados por trás, sem segurar o aviso de venda registrada.
      router.refresh();
      // Venda que já estava gravada (resposta perdida, aba duplicada): o caixa daquela venda já pode ter
      // impresso o cupom e aberto a gaveta. Nada automático de novo; o botão de imprimir continua na tela.
      if (res.replayed) return;
      const device = getDeviceSettings();
      const cash = attempt.input.payments.some((p) => p.method === "dinheiro");
      if (device.auto) void printer.print(() => loadReceipt(res.id), { cash });
      else if (device.mode === "direta" && device.drawer && cash) void printer.kickDrawer();
    });
  }

  function draftNow(): Draft | null {
    if (linked || done || (cart.length === 0 && payments.length === 0)) return null;
    cartId.current ??= newRequestId();
    return {
      v: 1,
      cart,
      professionalId,
      discount,
      payments,
      creditTerms,
      hadCustomer: !!customer || lost.current.customer,
      hadNotes: !!notes.trim() || lost.current.notes,
      sentAs: sentAs.current,
      requestId: cartId.current,
    };
  }
  useEffect(() => {
    if (draftReady.current) writeDraft(operator, draftNow());
  });

  /** A tentativa do rascunho foi gravada: o carrinho recuperado é dessa venda e não pode ser cobrado de novo. */
  function dropSentDraft(requestId: string) {
    if (sentAs.current !== requestId) return;
    sentAs.current = null;
    cartId.current = null;
    lost.current = { customer: false, notes: false };
    setCart([]);
    setPayments([]);
    setDiscount("");
    setProfessionalId("");
    writeDraft(operator, null);
  }

  // Carrinho de antes do F5 (só na venda avulsa; a do agendamento vem montada do próprio agendamento).
  const restoreDraft = useEffectEvent(() => {
    const d = linked ? null : readDraft(operator);
    draftReady.current = true;
    if (!d || cart.length) return;
    sentAs.current = d.sentAs;
    cartId.current = d.requestId ?? null;
    lost.current = { customer: d.hadCustomer, notes: d.hadNotes };
    setCart(d.cart);
    setPayments(d.payments);
    if (d.creditTerms) setCreditTerms(d.creditTerms);
    setDiscount(d.discount);
    setProfessionalId(d.professionalId);
    const missing = [d.hadCustomer && "o cliente", d.hadNotes && "a observação"].filter(Boolean).join(" e ");
    setRecovered((list) => [
      ...list,
      { text: `O carrinho foi recuperado depois de recarregar a página.${missing ? ` Escolha de novo ${missing}.` : ""}` },
    ]);
    // Já tinha sido enviado e o desfecho não chegou a esta aba: confere antes de deixar cobrar de novo.
    if (d.sentAs) {
      setCheckingDraft(d.sentAs);
      if (!listPending(operator).some((p) => p.requestId === d.sentAs)) resolveOrphan(d.sentAs);
    }
  });
  useEffect(() => {
    const t = setTimeout(restoreDraft, 0);
    return () => clearTimeout(t);
  }, [operator]);

  // Tentativa sem desfecho de antes de recarregar a página (ou de fechar o navegador), desta pessoa:
  // fica bloqueando novas vendas até o servidor dar o desfecho definitivo.
  useEffect(() => {
    const found = listPending(operator);
    if (!found.length) return;
    // Bloqueia já, e confere cada uma; as muito recentes esperam um pouco (podem ser de outra aba enviando).
    const timers = [setTimeout(() => holdOnOpen(found.map((p) => p.requestId)), 0)];
    timers.push(...found.map((p) => setTimeout(() => resolveOnOpen(p.requestId), Math.max(0, p.at + PENDING_GRACE_MS - Date.now()))));
    return () => timers.forEach(clearTimeout);
  }, [operator]);

  const onShortcut = useEffectEvent((e: KeyboardEvent) => {
    if (e.ctrlKey || e.altKey || e.metaKey || e.shiftKey || document.querySelector("dialog[open]")) return;
    const key = (Object.keys(POS_KEYS) as (keyof typeof POS_KEYS)[]).find((k) => POS_KEYS[k] === e.key);
    if (!key) return;
    // Várias dessas teclas têm função no navegador (F3 localiza, F6 vai para o endereço).
    e.preventDefault();
    if (e.repeat || submitting.current) return;
    if (done) {
      if (key === "search") reset();
      if (key === "finish" && printer.state.status !== "printing") void printReceipt(done.id);
      return;
    }
    if (key === "search") focusField(searchRef.current);
    else if (key === "quantity") focusField([...document.querySelectorAll<HTMLInputElement>("#pdv-itens input")].at(-1));
    else if (key === "discount") focusField(document.querySelector<HTMLInputElement>("#pdv-carrinho [name=discount]"));
    else if (key === "finish") finish();
    else payByKey(key);
  });
  useEffect(() => {
    const listener = (e: KeyboardEvent) => onShortcut(e);
    window.addEventListener("keydown", listener);
    return () => window.removeEventListener("keydown", listener);
  }, []);

  /** Setas andam pelos produtos encontrados; subir da primeira linha volta para a busca. */
  function onResultsKey(e: ReactKeyboardEvent) {
    const buttons = [...(resultsRef.current?.querySelectorAll("button") ?? [])];
    const i = buttons.indexOf(document.activeElement as HTMLButtonElement);
    if (i < 0) return;
    const columns = buttons.filter((b) => b.offsetTop === buttons[0].offsetTop).length;
    const step = { ArrowRight: 1, ArrowLeft: -1, ArrowDown: columns, ArrowUp: -columns }[e.key];
    if (!step) return;
    e.preventDefault();
    if (e.key === "ArrowUp" && i < columns) focusField(searchRef.current);
    // Última linha incompleta: descer leva ao último, para "Mostrar mais" ser alcançado.
    else (buttons[i + step] ?? (e.key === "ArrowDown" ? buttons.at(-1) : undefined))?.focus();
  }

  if (done) {
    return (
      <div className="mx-auto max-w-md drop-shadow-xl">
        <div className="receipt-edge animate-print rounded-t-lg bg-white px-6 pt-8 text-center">
          <svg viewBox="0 0 48 48" aria-hidden className="mx-auto mb-4 size-14 animate-pop">
            <circle cx="24" cy="24" r="24" className="fill-success-600" />
            <path
              d="m14.5 24.5 6.5 6.5 12.5-13"
              pathLength={1}
              strokeDasharray={1}
              className="animate-draw fill-none stroke-white"
              strokeWidth="4"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
          </svg>
          <p className="text-sm text-slate-500">Venda nº {done.number} registrada</p>
          {done.replayed && (
            <p className="text-sm text-slate-500">Ela já tinha sido gravada na tentativa anterior. Nada foi lançado de novo.</p>
          )}
          <p className="my-2 font-display text-4xl font-bold text-slate-900 tabular-nums">{formatMoney(done.totalCents)}</p>
          {done.changeCents > 0 && (
            <p className="mb-4 rounded-md bg-amber-50 px-3 py-3 text-2xl font-bold text-amber-900 tabular-nums">
              Troco: {formatMoney(done.changeCents)}
            </p>
          )}
          {linked && <p className="mb-4 text-sm text-success-700">Agendamento marcado como atendido.</p>}
          {done.fiscal.map((f) => (
            <p
              key={f.kind}
              className={`mb-3 rounded-md px-3 py-2 text-sm ${f.ok ? "bg-success-50 text-success-800" : "bg-red-50 text-red-700"}`}
            >
              {f.kind === "nfce" ? "NFC-e" : "NFS-e"}: {f.ok ? "emitida" : f.message}
            </p>
          ))}
          {printer.state.status === "error" && (
            <div className="mb-3 text-left">
              <FormMessage message={printer.state.message} />
            </div>
          )}
          <FormMessage message={error ?? undefined} />
          <div className="flex flex-wrap justify-center gap-2 pt-2 pb-4">
            {linked && (
              <Link href="/agenda" className="btn-secondary">
                Voltar à agenda
              </Link>
            )}
            <Button onClick={reset} autoFocus>
              Nova venda
              <KeyHint>{POS_KEYS.search}</KeyHint>
            </Button>
            <Link href={`/vendas/${done.id}`} className="btn-secondary">
              Ver venda
            </Link>
            <Button
              variant="secondary"
              aria-keyshortcuts={POS_KEYS.finish}
              disabled={printer.state.status === "printing"}
              onClick={() => void printReceipt(done.id)}
            >
              {printer.state.status === "printing" ? "Imprimindo..." : printer.state.status === "sent" ? "Imprimir de novo" : "Imprimir cupom"}
              <KeyHint>{POS_KEYS.finish}</KeyHint>
            </Button>
          </div>
        </div>
        {printer.sheet}
      </div>
    );
  }

  const stockOf = (l: CartLine) => products.find((p) => p.id === l.id)?.stockQty;

  return (
    <div className={cx("grid gap-4 lg:grid-cols-5", cart.length > 0 && "pb-20 lg:pb-0")}>
      {/* No celular o pagamento fica abaixo dos itens: esta barra mostra o total e leva até ele. */}
      {cart.length > 0 && (
        <div className="fixed inset-x-0 bottom-0 z-30 flex items-center justify-between gap-3 border-t border-slate-200 bg-white px-4 py-3 shadow-[0_-4px_16px_rgb(0_0_0/0.1)] lg:hidden">
          <span className="text-sm">
            {cart.length} {cart.length === 1 ? "item" : "itens"}
            <strong key={totals.totalCents} className="block origin-left animate-bump text-xl tabular-nums">
              {formatMoney(totals.totalCents)}
            </strong>
          </span>
          <Button type="button" onClick={() => {
              const calm = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
              document.getElementById("pdv-pagamento")?.scrollIntoView({ behavior: calm ? "auto" : "smooth", block: "start" });
            }}>
            Ir para o pagamento
          </Button>
        </div>
      )}
      {notice && !linked && (
        <p className="rounded-md bg-amber-50 px-3 py-2 text-sm text-amber-900 lg:col-span-5">{notice}</p>
      )}
      {/* Busca e itens da venda. Os produtos só aparecem enquanto se procura, entre a busca e a lista. No computador
          a coluna tem a altura da janela: com resultados na tela, quem encolhe é a lista, e a página não rola. */}
      <div className="flex min-w-0 flex-col gap-4 lg:col-span-3 lg:h-[max(26rem,calc(100dvh-8rem))]">
        <div className="relative">
          <ScanBarcode className="pointer-events-none absolute top-1/2 left-3 size-5 -translate-y-1/2 text-slate-400" aria-hidden />
          <Input
            ref={searchRef}
            name="search"
            aria-label="Buscar produto ou serviço"
            aria-describedby="pdv-busca-ajuda"
            autoFocus
            aria-keyshortcuts={POS_KEYS.search}
            autoComplete="off"
            value={search}
            onChange={(e) => {
              searchWaiting.current = false;
              setSearch(e.target.value);
            }}
            onKeyDown={(e) => {
              if (e.key === "Enter") {
                e.preventDefault();
                onSearchEnter();
              } else if (e.key === "ArrowDown") {
                e.preventDefault();
                resultsRef.current?.querySelector("button")?.focus();
              } else if (e.key === "Escape") {
                searchWaiting.current = false;
                setSearch("");
              }
            }}
            placeholder="Buscar produto ou serviço, ou ler código de barras (ex.: 3*pão ou 3*7891234567890)"
            className="w-full py-3 pl-11 text-base"
          />
        </div>
        <span id="pdv-busca-ajuda" className="sr-only">
          Digite o nome ou leia o código de barras. Seta para baixo entra nos resultados e Enter coloca o item na venda.
        </span>
        <span role="status" className="sr-only">
          {!term
            ? ""
            : matches.length === 0
              ? loadingProducts ? "Carregando os produtos" : "Nada encontrado"
              : `${matches.length} ${matches.length === 1 ? "resultado" : "resultados"}${hidden > 0 ? `, ${results.length} à mostra` : ""}`}
        </span>
        {queuedCount > 0 && (
          <p role="status" className="rounded-md bg-amber-50 px-3 py-2 text-sm text-amber-900">
            {queuedCount === 1 ? "1 leitura espera" : `${queuedCount} leituras esperam`} a lista de produtos terminar de carregar. A venda só pode ser finalizada depois disso.
          </p>
        )}
        {productsFailed && (
          <div role="alert" className="flex flex-wrap items-center justify-between gap-2 rounded-md bg-red-50 px-3 py-2 text-sm text-red-900">
            {loadingProducts ? "A lista de produtos não chegou inteira." : "Não foi possível atualizar preços e estoque da lista."}
            <Button type="button" variant="secondary" onClick={() => router.refresh()}>
              Tentar de novo
            </Button>
          </div>
        )}
        {term && (results.length === 0 ? (
            <p className="text-sm text-slate-500">{loadingProducts ? "Carregando os produtos..." : "Nenhum item encontrado."}</p>
          ) : (
            <div ref={resultsRef} onKeyDown={onResultsKey} className="-m-2 grid max-h-72 shrink-0 grid-cols-[repeat(auto-fill,minmax(min(9rem,47%),1fr))] gap-2 overflow-y-auto p-2">
              {results.map((item) => {
                const inCart = cart.find((l) => l.key === item.key);
                return (
                  <button
                    key={item.key}
                    type="button"
                    onClick={() => add(item, searchQty)}
                    className={cx(
                      "relative flex min-h-20 flex-col justify-between rounded-lg border bg-white p-3 text-left text-sm shadow-sm hover:border-emerald-400 hover:shadow-md active:scale-[0.97]",
                      inCart ? "border-emerald-500 ring-1 ring-emerald-500" : "border-slate-200",
                    )}
                  >
                    {inCart && (
                      <span
                        key={inCart.qty}
                        aria-hidden
                        className="absolute -top-2 -right-1.5 grid h-6 min-w-6 animate-pop place-items-center rounded-full bg-honey px-1.5 text-xs font-bold text-emerald-950 tabular-nums"
                      >
                        {inCart.qty}
                      </span>
                    )}
                    <span className="line-clamp-2 font-medium text-slate-900">{item.name}</span>
                    <span className="mt-1 flex w-full flex-wrap items-center justify-between gap-x-1">
                      <span className="font-semibold text-emerald-700 tabular-nums">
                        {formatMoney(item.priceCents)}
                        {item.unit !== "UN" && <span className="text-xs text-slate-500">/{item.unit}</span>}
                      </span>
                      {item.kind === "service" ? (
                        <span className="rounded-full bg-amber-50 px-2 text-xs text-amber-800">serviço</span>
                      ) : (
                        <span className={cx("text-xs whitespace-nowrap", (item.stockQty ?? 0) <= 0 ? "text-red-600" : "text-slate-500")}>
                          est. <Qty value={item.stockQty ?? 0} unit={item.unit} />
                        </span>
                      )}
                    </span>
                  </button>
                );
              })}
              {hidden > 0 && (
                <button
                  type="button"
                  onClick={showMore}
                  className="col-span-full rounded-md border border-slate-300 bg-white px-3 py-2 text-sm font-semibold text-emerald-800 hover:border-emerald-500 hover:bg-emerald-50"
                >
                  Mostrar mais ({hidden})
                </button>
              )}
            </div>
          ))}
        <CartItems
          cart={cart}
          stockOf={stockOf}
          locked={checkingDraft !== null}
          onQty={(key, qty) => setCart((prev) => prev.map((x) => (x.key === key ? { ...x, qty } : x)))}
          onRemove={(key) => setCart((prev) => prev.filter((x) => x.key !== key))}
          onDone={() => focusField(searchRef.current)}
        />
      </div>

      {/* Cliente, total e pagamento */}
      <Card id="pdv-carrinho" className="flex flex-col gap-4 lg:col-span-2 lg:self-start">
        {linked && (
          <div className="flex items-start justify-between gap-2 rounded-md bg-indigo-50 px-3 py-2 text-sm text-indigo-900">
            <span>
              Cobrando agendamento: <strong>{linked.label}</strong>
              <span className="block text-xs text-indigo-700">Ao finalizar, ele fica como atendido. Dá para incluir produtos e outros serviços.</span>
            </span>
            <button type="button" onClick={() => setLinked(null)} className="text-xs text-indigo-700 underline" disabled={pending}>
              desvincular
            </button>
          </div>
        )}
        {checkingDraft && (
          <p role="status" className="rounded-md bg-amber-50 px-3 py-2 text-sm text-amber-800">
            Conferindo se a venda deste carrinho já foi registrada. Aguarde para mexer nele.
          </p>
        )}
        {/* Carrinho recuperado que já tinha sido enviado: travado até saber se virou venda, para nada novo sumir junto. */}
        <fieldset disabled={checkingDraft !== null} className="contents">
        <div className="grid grid-cols-2 gap-2">
          <label className="col-span-2 flex flex-col gap-1 text-sm">
            <span className="font-medium text-slate-700">Cliente (opcional)</span>
            <Lookup kind="clientes" selected={customer} onSelect={setCustomer} placeholder="Consumidor não identificado" disabled={pending} />
          </label>
          {professionals.length > 0 && (
            <label className="col-span-2 flex flex-col gap-1 text-sm">
              <span className="font-medium text-slate-700">Profissional (opcional)</span>
              <Select name="professionalId" value={professionalId} onChange={(e) => setProfessionalId(e.target.value)}>
                <option value="">Nenhum</option>
                {professionals.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name}
                  </option>
                ))}
              </Select>
            </label>
          )}
          <label className="flex flex-col gap-1 text-sm">
            <span className="font-medium text-slate-700">Desconto (R$)</span>
            <Input name="discount" inputMode="decimal" placeholder="0,00" value={discount} onChange={(e) => setDiscount(e.target.value)} />
          </label>
          <label className="flex flex-col gap-1 text-sm">
            <span className="font-medium text-slate-700">Observação</span>
            <Input name="notes" value={notes} onChange={(e) => setNotes(e.target.value)} maxLength={500} />
          </label>
        </div>

        <dl className="space-y-1 border-t border-slate-200 pt-3 text-sm">
          <div className="flex justify-between">
            <dt>Subtotal</dt>
            <dd>{formatMoney(totals.subtotalCents)}</dd>
          </div>
          {totals.discountCents > 0 && (
            <div className="flex justify-between text-slate-600">
              <dt>Desconto</dt>
              <dd>- {formatMoney(totals.discountCents)}</dd>
            </div>
          )}
          <div className="mt-2 flex items-baseline justify-between rounded-md bg-emerald-950 px-4 py-3 text-white">
            <dt className="font-medium">Total</dt>
            <dd key={totals.totalCents} className="origin-right animate-bump font-display text-3xl font-bold tabular-nums">
              {formatMoney(totals.totalCents)}
            </dd>
          </div>
        </dl>

        <div id="pdv-pagamento" className="scroll-mt-4">
          <h2 className="mb-2 font-semibold">Pagamento</h2>
          <div className="mb-2 flex flex-wrap gap-1">
            {methods.map((m) => (
              <button
                key={m.value}
                type="button"
                disabled={cart.length === 0 || (m.value === CREDIT_METHOD && onCredit)}
                aria-keyshortcuts={m.value === "outro" || m.value === CREDIT_METHOD ? undefined : POS_KEYS[m.value]}
                onClick={() => quickPay(m.value)}
                className="rounded-md border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-medium shadow-sm hover:border-emerald-500 hover:bg-emerald-50 active:scale-95 disabled:opacity-50"
              >
                + {m.label}
                {m.value !== "outro" && m.value !== CREDIT_METHOD && <KeyHint>{POS_KEYS[m.value]}</KeyHint>}
              </button>
            ))}
          </div>
          {payments.map((p, i) => (
            <div key={i} className="mb-1 flex animate-line gap-2">
              <Select
                aria-label="Forma de pagamento"
                value={p.method}
                onChange={(e) =>
                  setPayments((prev) => prev.map((x, j) => (j === i ? { ...x, method: e.target.value as PaymentMethodValue } : x)))
                }
                className="flex-1"
              >
                {methods.map((m) => (
                  <option key={m.value} value={m.value}>
                    {m.label}
                  </option>
                ))}
              </Select>
              <Input
                aria-label="Valor"
                inputMode="decimal"
                value={p.amount}
                onChange={(e) => setPayments((prev) => prev.map((x, j) => (j === i ? { ...x, amount: e.target.value } : x)))}
                onKeyDown={(e) => e.key === "Enter" && finish()}
                className="w-28 text-right"
              />
              <button
                type="button"
                aria-label="Remover pagamento"
                onClick={() => setPayments((prev) => prev.filter((_, j) => j !== i))}
                className="rounded-md p-1 text-slate-400 hover:bg-red-50 hover:text-red-600"
              >
                <X className="size-4" aria-hidden />
              </button>
            </div>
          ))}
          {onCredit && <CreditPanel amountCents={creditCents} terms={creditTerms} onChange={setCreditTerms} customer={customer} disabled={pending} />}
          <dl className="mt-2 space-y-1 text-sm">
            <div className="flex justify-between">
              <dt>Pago</dt>
              <dd>{formatMoney(totals.paidCents - creditCents)}</dd>
            </div>
            {creditCents > 0 && (
              <div className="flex justify-between">
                <dt>No crediário</dt>
                <dd>{formatMoney(creditCents)}</dd>
              </div>
            )}
            {totals.remainingCents > 0 && (
              <div className="flex justify-between font-medium text-red-600">
                <dt>Falta</dt>
                <dd>{formatMoney(totals.remainingCents)}</dd>
              </div>
            )}
            {totals.changeCents > 0 && (
              <div className="flex justify-between font-medium text-amber-700">
                <dt>Troco</dt>
                <dd>{formatMoney(totals.changeCents)}</dd>
              </div>
            )}
          </dl>
        </div>
        </fieldset>

        {recovered.map((note, i) => (
          <p key={i} role="status" className="rounded-md bg-amber-50 px-3 py-2 text-sm text-amber-800">
            {note.text}{" "}
            {note.href && (
              <Link href={note.href} className="underline">
                Ver venda
              </Link>
            )}
          </p>
        ))}
        <FormMessage message={error ?? undefined} />
        {(uncertain || orphan) && (
          <Button type="button" variant="secondary" onClick={confirmUncertain} disabled={pending || (orphans.length > 0 && orphans.every((o) => o.checking))} className="w-full">
            {orphans.length > 0 && orphans.every((o) => o.checking) ? "Conferindo a venda anterior..." : "Conferir a venda anterior"}
          </Button>
        )}
        <div className="flex gap-2">
          <Button type="button" onClick={finish} aria-keyshortcuts={POS_KEYS.finish} disabled={pending || cart.length === 0} className="flex-1 py-3 text-base">
            {pending ? "Registrando..." : "Finalizar venda"}
            <KeyHint>{POS_KEYS.finish}</KeyHint>
          </Button>
          <Button type="button" variant="secondary" onClick={reset} disabled={pending}>
            Limpar
          </Button>
        </div>
      </Card>
    </div>
  );
}
