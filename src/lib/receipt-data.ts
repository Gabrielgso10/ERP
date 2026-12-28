/** Conteúdo do cupom já formatado: a mesma fonte para a tela, a impressora instalada e a impressão direta. */
export type ReceiptData = {
  company: { name: string; legalName: string | null; document: string | null; address: string | null; logoVersion: string | null };
  title: string;
  /** Avisos em destaque: sem valor fiscal, contingência, venda cancelada. */
  notices: string[];
  items: { description: string; detail: string; total: string }[];
  /** Linhas "rótulo ... valor" antes e depois do total. */
  summary: [string, string][];
  total: string;
  payments: [string, string][];
  footer: string[];
  nfce: {
    header: string;
    /** Linhas centralizadas: consulta, chave e protocolo. */
    lines: string[];
    qrUrl: string | null;
    qrSvg: string | null;
    note: string | null;
  } | null;
};

export function sampleReceipt(companyName: string, logoVersion: string | null, when: string): ReceiptData {
  return {
    company: { name: companyName, legalName: null, document: null, address: null, logoVersion },
    title: "TESTE DE IMPRESSÃO - NÃO É VENDA",
    notices: [],
    items: [
      { description: "Pão de queijo", detail: "3 UN x R$ 4,50", total: "R$ 13,50" },
      { description: "Café com açúcar", detail: "1 UN x R$ 6,00", total: "R$ 6,00" },
    ],
    summary: [["Subtotal", "R$ 19,50"]],
    total: "R$ 19,50",
    payments: [["Dinheiro", "R$ 20,00"], ["Troco", "R$ 0,50"]],
    footer: [when, "Acentos: á à â ã é ê í ó ô õ ú ç"],
    nfce: null,
  };
}
