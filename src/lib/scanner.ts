/**
 * Leitor de código de barras em "modo teclado" (o padrão de fábrica dos leitores USB e Bluetooth):
 * para o computador ele é um teclado que digita muito rápido e aperta Enter no fim. O navegador não diz
 * qual aparelho apertou a tecla, então o leitor é reconhecido pelo ritmo. É um palpite muito bom, não uma
 * certeza: por isso há regra mais dura dentro de campos e dá para desligar em Aparelhos.
 */
const MAX_AVERAGE_GAP_MS = 60;
/** Num campo de texto a pessoa pode estar digitando uma rajada curta: exige o ritmo de máquina ou um EAN/UPC válido. */
const FIELD_AVERAGE_GAP_MS = 30;
/** Um engasgo do computador ou do Bluetooth no meio da leitura não pode cortar o código em dois. */
export const SCAN_MAX_GAP_MS = 200;
const MIN_LENGTH = 4;

export type ScanKey = { key: string; time: number; repeat?: boolean; modified?: boolean; /** O cursor está num campo de texto. */ inField?: boolean };

export class ScanBuffer {
  private code = "";
  private first = 0;
  private last = 0;

  /** Devolve o código quando a tecla encerra uma leitura. `started` indica o primeiro caractere de uma sequência. */
  push({ key, time, repeat, modified, inField }: ScanKey): { started: boolean; scan: string | null } {
    const none = { started: false, scan: null };
    if (key === "Shift" || key === "CapsLock") return none;
    if (key === "Enter" || key === "Tab") {
      const scan = !modified && !repeat && this.fast(inField) && time - this.last <= SCAN_MAX_GAP_MS ? this.code : null;
      this.reset();
      return { started: false, scan };
    }
    // Tecla segurada também repete rápido, mas não é leitor.
    if (modified || repeat || key.length !== 1) {
      this.reset();
      return none;
    }
    const started = this.code === "" || time - this.last > SCAN_MAX_GAP_MS;
    if (started) this.first = time;
    this.code = started ? key : this.code + key;
    this.last = time;
    return { started, scan: null };
  }

  /** Leitor sem Enter no fim: só vale se a sequência for um EAN/UPC com dígito verificador certo. */
  flush(): string | null {
    const code = this.fast() && isGtin(this.code) ? this.code : null;
    this.reset();
    return code;
  }

  private fast(inField = false): boolean {
    const limit = inField && !isGtin(this.code) ? FIELD_AVERAGE_GAP_MS : MAX_AVERAGE_GAP_MS;
    return this.code.length >= MIN_LENGTH && (this.last - this.first) / (this.code.length - 1) <= limit;
  }

  reset() {
    this.code = "";
  }
}

/** EAN-8, UPC-A, EAN-13 ou GTIN-14 com o dígito verificador correto. */
export function isGtin(code: string): boolean {
  if (!/^(\d{8}|\d{12,14})$/.test(code)) return false;
  const digits = [...code].map(Number);
  const check = digits.pop()!;
  const sum = digits.reverse().reduce((s, d, i) => s + d * (i % 2 ? 1 : 3), 0);
  return (10 - (sum % 10)) % 10 === check;
}

/** Leitores mandam o UPC de 12 dígitos com ou sem o zero que completa o EAN-13: compara sem os zeros da frente. */
export function normalizeCode(code: string): string {
  const c = code.trim().toLowerCase();
  return /^\d{8,}$/.test(c) ? c.replace(/^0+/, "") : c;
}

export function findByCode<T>(items: readonly T[], code: string, codesOf: (item: T) => readonly (string | null | undefined)[]): T | undefined {
  const exact = code.trim().toLowerCase();
  if (!exact) return undefined;
  const loose = normalizeCode(exact);
  return (
    items.find((i) => codesOf(i).some((c) => c?.trim().toLowerCase() === exact)) ??
    items.find((i) => codesOf(i).some((c) => c && normalizeCode(c) === loose))
  );
}

/** Quantidade antes do código ou do nome: "3*7891234567890", "0,5*pão". */
export function splitQuantity(text: string) {
  const query = text.trim().toLowerCase();
  const prefix = query.match(/^(\d+(?:[.,]\d{1,3})?)\*(.*)$/);
  return prefix ? { qty: prefix[1].replace(".", ","), term: prefix[2].trim() } : { qty: "1", term: query };
}

/**
 * Quantidade e código de uma leitura no PDV. O "3*" digitado antes pode já estar no campo (`before`), vir
 * grudado no código quando a leitura começa logo em seguida, ou ficar dividido entre os dois. Outro texto que
 * estivesse no campo não faz parte da leitura.
 */
export function readScan(before: string, code: string): { qty: string; term: string } {
  const read = splitQuantity(code.trim().replace(/^\*/, ""));
  const joined = splitQuantity(before.trim() + code.trim());
  return joined.term === read.term ? joined : read;
}
