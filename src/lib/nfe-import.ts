import { DOMParser } from "@xmldom/xmldom";

/**
 * Leitura do XML da NF-e (modelo 55) que o fornecedor manda junto com a mercadoria.
 * Função pura: não acessa banco. Serve para pré-preencher uma compra.
 */

export type NfeItem = {
  /** Código do produto no fornecedor (cProd): não é o nosso SKU. */
  supplierCode: string;
  /** Código de barras, quando o fornecedor informa (cEAN diferente de "SEM GTIN"). */
  barcode: string | null;
  description: string;
  ncm: string | null;
  unit: string;
  /** Quantidade com 3 casas, no formato do resto do sistema ("12.000"). */
  quantity: string;
  /** Valor bruto do item na nota (vProd), em centavos. */
  totalCents: number;
  /** Desconto do item (vDesc), em centavos. */
  discountCents: number;
};

export type SupplierNfe = {
  /** Chave de acesso de 44 dígitos. */
  key: string;
  number: string;
  series: string;
  /** Data de emissão (AAAA-MM-DD). */
  issueDate: string;
  supplier: { document: string; name: string; tradeName: string | null; phone: string | null; email: string | null };
  /** CNPJ/CPF de quem comprou, para avisar quando a nota é de outra empresa. */
  buyerDocument: string | null;
  items: NfeItem[];
  excludedItems: NfeItem[];
  productsCents: number;
  discountCents: number;
  freightCents: number;
  /** Seguro, outras despesas, IPI, ST e o que mais compõe o total além dos produtos e do frete. */
  otherCents: number;
  totalCents: number;
};

export type ParseResult = { ok: true; nfe: SupplierNfe } | { ok: false; error: string };

const MAX_XML_BYTES = 2 * 1024 * 1024;

/** "1234.56" → 123456 sem passar por float. Aceita até 10 casas (a NF-e usa até 10 no vUnCom). */
export function decimalToCents(value: string | null | undefined): number {
  const v = (value ?? "").trim();
  if (!/^-?\d+(\.\d+)?$/.test(v)) return 0;
  const neg = v.startsWith("-");
  const [int, frac = ""] = v.replace("-", "").split(".");
  const cents = Number(int) * 100 + Number((frac + "00").slice(0, 2)) + (Number(frac[2] ?? "0") >= 5 ? 1 : 0);
  return neg ? -cents : cents;
}

/** "12.5000" → "12.500". Quantidade com mais de 3 casas é arredondada. */
export function decimalToQuantity(value: string | null | undefined): string | null {
  const v = (value ?? "").trim();
  if (!/^\d+(\.\d+)?$/.test(v)) return null;
  const [int, frac = ""] = v.split(".");
  const milli = BigInt(int) * BigInt(1000) + BigInt((frac + "000").slice(0, 3)) + BigInt(Number(frac[3] ?? "0") >= 5 ? 1 : 0);
  const s = milli.toString().padStart(4, "0");
  return `${s.slice(0, -3)}.${s.slice(-3)}`;
}

const NFE_NS = "http://www.portalfiscal.inf.br/nfe";

function first(parent: Element | Document | null | undefined, tag: string): Element | null {
  if (!parent) return null;
  const byNs = parent.getElementsByTagNameNS(NFE_NS, tag);
  if (byNs.length) return byNs[0] as Element;
  const plain = parent.getElementsByTagName(tag);
  return plain.length ? (plain[0] as Element) : null;
}

function text(parent: Element | null | undefined, tag: string): string | null {
  const el = first(parent, tag);
  const v = el?.textContent?.trim();
  return v ? v : null;
}

function children(parent: Element, tag: string): Element[] {
  const out: Element[] = [];
  for (let n = parent.firstChild; n; n = n.nextSibling) {
    if (n.nodeType === 1 && (n as Element).localName === tag) out.push(n as Element);
  }
  return out;
}

const onlyDigits = (v: string | null) => (v ? v.replace(/\D/g, "") : "");

export function parseSupplierNfe(xml: string): ParseResult {
  if (!xml || !xml.trim()) return { ok: false, error: "O arquivo está vazio." };
  if (xml.length > MAX_XML_BYTES) return { ok: false, error: "Arquivo grande demais para um XML de NF-e (máximo 2 MB)." };
  // NF-e não usa DTD; recusar evita entidades externas e "billion laughs".
  if (/<!DOCTYPE|<!ENTITY/i.test(xml)) return { ok: false, error: "XML com DOCTYPE não é aceito." };

  let doc: Document;
  const errors: string[] = [];
  try {
    doc = new DOMParser({
      errorHandler: {
        warning: () => {},
        error: (msg: string) => errors.push(msg),
        fatalError: (msg: string) => errors.push(msg),
      },
    }).parseFromString(xml.replace(/^\uFEFF/, ""), "text/xml") as unknown as Document;
  } catch {
    return { ok: false, error: "Não foi possível ler o XML. Confira se é o arquivo da nota (termina em .xml)." };
  }
  if (errors.length || !doc?.documentElement) {
    return { ok: false, error: "Não foi possível ler o XML. Confira se é o arquivo da nota (termina em .xml)." };
  }

  const inf = first(doc, "infNFe");
  if (!inf) return { ok: false, error: "Este XML não é de uma NF-e (não tem o grupo infNFe)." };

  const ide = first(inf, "ide");
  const mod = text(ide, "mod");
  if (mod && mod !== "55" && mod !== "65") return { ok: false, error: `Modelo de documento ${mod} não suportado.` };

  const key = onlyDigits(inf.getAttribute("Id"));
  if (key.length !== 44) return { ok: false, error: "Chave de acesso não encontrada no XML." };

  const emit = first(inf, "emit");
  const supplierDoc = onlyDigits(text(emit, "CNPJ") ?? text(emit, "CPF"));
  const supplierName = text(emit, "xNome");
  if (!supplierDoc || !supplierName) return { ok: false, error: "Emitente da nota não encontrado no XML." };
  const dest = first(inf, "dest");

  const validAmount = (v: string | null) => v != null && /^\d{1,10}(?:\.\d{1,2})?$/.test(v) && decimalToCents(v) <= 2147483647;
  const items: NfeItem[] = [];
  const excludedItems: NfeItem[] = [];
  for (const det of children(inf, "det")) {
    const prod = first(det, "prod");
    const line = items.length + excludedItems.length + 1;
    if (line > 300) return { ok: false, error: "A compra aceita no máximo 300 itens." };
    if (!prod || !validAmount(text(prod, "vProd")) || !validAmount(text(prod, "vDesc") ?? "0")) {
      return { ok: false, error: `Valor inválido no item ${line} da nota.` };
    }
    const quantity = decimalToQuantity(text(prod, "qCom"));
    const description = text(prod, "xProd");
    if (!quantity || !description || Number(quantity) <= 0 || Number(quantity) >= 1e11) {
      return { ok: false, error: `Item ${det.getAttribute("nItem") ?? line} da nota sem quantidade ou descrição.` };
    }
    const ean = (text(prod, "cEAN") ?? "").replace(/\D/g, "");
    // MOC I17b define apenas a composição de vProd. A compra automática usa
    // linhas com base para rateio e deixa as demais para conferência física.
    const flags = children(prod, "indTot");
    const flag = flags.length ? flags[0].textContent?.trim() : "1";
    if (flags.length > 1 || (flag !== "0" && flag !== "1")) {
      return { ok: false, error: `indTot inválido no item ${line} da nota.` };
    }
    const destination = flag === "0" ? excludedItems : items;
    destination.push({
      supplierCode: text(prod, "cProd") ?? "",
      barcode: ean.length >= 8 ? ean : null,
      description,
      ncm: text(prod, "NCM"),
      unit: (text(prod, "uCom") ?? "UN").toUpperCase().slice(0, 6),
      quantity,
      totalCents: decimalToCents(text(prod, "vProd")),
      discountCents: decimalToCents(text(prod, "vDesc")),
    });
  }
  if (!items.length && excludedItems.length) {
    return { ok: false, error: "Todos os itens estão fora do total (indTot=0). Confira o recebimento e registre manualmente o estoque aplicável." };
  }
  if (!items.length) return { ok: false, error: "A nota não tem itens." };

  const tot = first(first(inf, "total"), "ICMSTot");
  if (tot && (!validAmount(text(tot, "vProd")) || !validAmount(text(tot, "vNF")) ||
      !validAmount(text(tot, "vDesc") ?? "0") || !validAmount(text(tot, "vFrete") ?? "0"))) {
    return { ok: false, error: "Totais inválidos no XML da nota." };
  }
  const productsCents = tot ? decimalToCents(text(tot, "vProd")) : items.reduce((a, i) => a + i.totalCents, 0);
  const discountCents = tot ? decimalToCents(text(tot, "vDesc")) : items.reduce((a, i) => a + i.discountCents, 0);
  const freightCents = tot ? decimalToCents(text(tot, "vFrete")) : 0;
  const totalCents = tot ? decimalToCents(text(tot, "vNF")) : productsCents - discountCents + freightCents;
  if (productsCents !== items.reduce((sum, item) => sum + item.totalCents, 0) || totalCents < 0 || productsCents > 2147483647) {
    return { ok: false, error: "Confira a soma dos itens e os totais da nota antes de importar." };
  }
  const otherCents = totalCents - (productsCents - discountCents + freightCents);

  const issued = text(ide, "dhEmi") ?? text(ide, "dEmi") ?? "";
  return {
    ok: true,
    nfe: {
      key,
      number: text(ide, "nNF") ?? "",
      series: text(ide, "serie") ?? "",
      issueDate: /^\d{4}-\d{2}-\d{2}/.test(issued) ? issued.slice(0, 10) : "",
      supplier: {
        document: supplierDoc,
        name: supplierName,
        tradeName: text(emit, "xFant"),
        phone: onlyDigits(text(first(emit, "enderEmit"), "fone")) || null,
        email: text(emit, "email"),
      },
      buyerDocument: onlyDigits(text(dest, "CNPJ") ?? text(dest, "CPF")) || null,
      items,
      excludedItems,
      productsCents,
      discountCents,
      freightCents,
      otherCents,
      totalCents,
    },
  };
}

/**
 * Frete e desconto da compra para o total bater com o da nota: frete leva também seguro,
 * outras despesas, IPI e ST; se o "resto" for negativo (ex.: ICMS desonerado), vira desconto.
 */
export function purchaseExtras(nfe: Pick<SupplierNfe, "freightCents" | "otherCents" | "discountCents">) {
  const extra = nfe.freightCents + nfe.otherCents;
  return extra >= 0
    ? { freightCents: extra, discountCents: nfe.discountCents }
    : { freightCents: 0, discountCents: nfe.discountCents - extra };
}

/** Custo unitário em centavos para a quantidade que entra no estoque (que pode ser diferente da unidade do fornecedor). */
export function unitCostFor(totalCents: number, quantity: string): number {
  const q = Number(quantity);
  return q > 0 ? Math.round(totalCents / q) : 0;
}

export function normalizeName(name: string): string {
  return name
    .toLowerCase()
    .normalize("NFD")
    .replace(/\p{M}/gu, "")
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}

/** Sugere o produto já cadastrado: primeiro pelo código de barras, depois pelo nome igual (sem acentos). */
export function suggestProduct<T extends { id: string; name: string; barcode: string | null }>(item: Pick<NfeItem, "barcode" | "description">, products: T[]): T | null {
  if (item.barcode) {
    const byBarcode = products.find((p) => p.barcode && p.barcode.replace(/\D/g, "") === item.barcode);
    if (byBarcode) return byBarcode;
  }
  const name = normalizeName(item.description);
  return products.find((p) => normalizeName(p.name) === name) ?? null;
}
