import { buildZip } from "./zip";

/**
 * Planilha do Excel (.xlsx) simples, sem biblioteca: valores com tipo e formato, sem fórmulas.
 * Texto vai sempre como texto, então um nome começado por "=" não vira fórmula.
 */

const STYLES = ["text", "bold", "title", "header", "money", "moneyBold", "qty", "int", "intBold", "date", "dateTime", "wrap", "boldRight"] as const;
type Style = (typeof STYLES)[number];
export type Cell = string | null | { value: string | number; style: Style };

/** Número de série do Excel: dias desde 30/12/1899. */
const serial = (isoDate: string) => Date.parse(`${isoDate}T00:00:00Z`) / 86_400_000 + 25569;

export const cell = {
  bold: (value: string): Cell => ({ value, style: "bold" }),
  /** Título de coluna de valores. */
  boldRight: (value: string): Cell => ({ value, style: "boldRight" }),
  title: (value: string): Cell => ({ value, style: "title" }),
  wrap: (value: string): Cell => ({ value, style: "wrap" }),
  money: (cents: number, bold = false): Cell => ({ value: cents / 100, style: bold ? "moneyBold" : "money" }),
  qty: (value: number): Cell => ({ value, style: "qty" }),
  int: (value: number, bold = false): Cell => ({ value, style: bold ? "intBold" : "int" }),
  /** AAAA-MM-DD. */
  date: (isoDate: string): Cell => ({ value: serial(isoDate), style: "date" }),
  /** Momento no horário de Brasília (UTC-3). */
  dateTime: (d: Date): Cell => ({ value: Math.round((d.getTime() / 86_400_000 - 3 / 24 + 25569) * 1e6) / 1e6, style: "dateTime" }),
};

export type Sheet = {
  name: string;
  /** Largura de cada coluna, em caracteres. */
  widths: number[];
  rows: Cell[][];
  /** A primeira linha é cabeçalho: fica fixa e ganha filtro. */
  header?: boolean;
  /** A última linha é o total: fica fora do filtro. */
  total?: boolean;
};

const escapeXml = (s: string) =>
  s
    // Caracteres de controle e metades de par substituto são proibidos no XML e fariam o Excel recusar o arquivo.
    .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\ufffe\uffff]/g, "")
    .toWellFormed()
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");

function columnName(index: number): string {
  let name = "";
  for (let n = index + 1; n > 0; n = Math.floor((n - 1) / 26)) name = String.fromCharCode(65 + ((n - 1) % 26)) + name;
  return name;
}

const HEAD = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n';
const MAIN = "http://schemas.openxmlformats.org/spreadsheetml/2006/main";
const REL = "http://schemas.openxmlformats.org/officeDocument/2006/relationships";
const PKG = "http://schemas.openxmlformats.org/package/2006";

function sheetXml(sheet: Sheet): string {
  const rows = sheet.rows.map((row, r) => {
    const cells = row.map((c, i) => {
      if (c == null) return `<c r="${columnName(i)}${r + 1}"/>`;
      const { value, style } = typeof c === "string" ? { value: c, style: sheet.header && r === 0 ? ("header" as const) : ("text" as const) } : c;
      const attrs = `r="${columnName(i)}${r + 1}" s="${STYLES.indexOf(style)}"`;
      return typeof value === "number"
        ? `<c ${attrs}><v>${value}</v></c>`
        : `<c ${attrs} t="inlineStr"><is><t xml:space="preserve">${escapeXml(value)}</t></is></c>`;
    });
    return `<row r="${r + 1}">${cells.join("")}</row>`;
  });
  const last = sheet.rows.length - (sheet.total ? 1 : 0);
  return (
    `${HEAD}<worksheet xmlns="${MAIN}"><sheetPr><pageSetUpPr fitToPage="1"/></sheetPr><sheetViews><sheetView workbookViewId="0"${sheet.header ? "" : ' showGridLines="0"'}>` +
    (sheet.header ? '<pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/>' : "") +
    `</sheetView></sheetViews><cols>${sheet.widths.map((w, i) => `<col min="${i + 1}" max="${i + 1}" width="${w}" customWidth="1"/>`).join("")}</cols>` +
    `<sheetData>${rows.join("")}</sheetData>` +
    (sheet.header && last > 1 ? `<autoFilter ref="A1:${columnName(sheet.widths.length - 1)}${last}"/>` : "") +
    `<pageSetup paperSize="9" orientation="landscape" fitToHeight="0"/></worksheet>`
  );
}

// numFmt 4 = #,##0.00 · 3 = #,##0 (o Excel usa a pontuação do idioma de quem abre).
const STYLES_XML =
  `${HEAD}<styleSheet xmlns="${MAIN}">` +
  '<numFmts count="3"><numFmt numFmtId="164" formatCode="#,##0.###"/><numFmt numFmtId="165" formatCode="dd/mm/yyyy"/><numFmt numFmtId="166" formatCode="dd/mm/yyyy hh:mm"/></numFmts>' +
  '<fonts count="3"><font><sz val="11"/><name val="Calibri"/></font><font><b/><sz val="11"/><name val="Calibri"/></font><font><b/><sz val="16"/><name val="Calibri"/></font></fonts>' +
  '<fills count="3"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill><fill><patternFill patternType="solid"><fgColor rgb="FFE2E8F0"/></patternFill></fill></fills>' +
  "<borders count=\"1\"><border/></borders><cellStyleXfs count=\"1\"><xf/></cellStyleXfs>" +
  `<cellXfs count="${STYLES.length}">` +
  STYLES.map((s) => {
    const font = s === "title" ? 2 : ["bold", "header", "moneyBold", "intBold", "boldRight"].includes(s) ? 1 : 0;
    const format = { money: 4, moneyBold: 4, qty: 164, int: 3, intBold: 3, date: 165, dateTime: 166 }[s as string] ?? 0;
    const align = s === "wrap" ? '<alignment vertical="top" wrapText="1"/>' : s === "boldRight" ? '<alignment horizontal="right"/>' : "";
    return `<xf numFmtId="${format}" fontId="${font}" fillId="${s === "header" ? 2 : 0}" borderId="0" xfId="0" applyNumberFormat="1" applyFont="1" applyFill="1"${align ? ' applyAlignment="1"' : ""}>${align}</xf>`;
  }).join("") +
  '</cellXfs><cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles></styleSheet>';

export async function buildXlsx(sheets: Sheet[]): Promise<Buffer> {
  const sheetPath = (i: number) => `worksheets/sheet${i + 1}.xml`;
  return buildZip([
    {
      name: "[Content_Types].xml",
      data:
        `${HEAD}<Types xmlns="${PKG}/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/>` +
        '<Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>' +
        '<Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>' +
        sheets.map((_, i) => `<Override PartName="/xl/${sheetPath(i)}" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>`).join("") +
        "</Types>",
    },
    { name: "_rels/.rels", data: `${HEAD}<Relationships xmlns="${PKG}/relationships"><Relationship Id="rId1" Type="${REL}/officeDocument" Target="xl/workbook.xml"/></Relationships>` },
    {
      name: "xl/workbook.xml",
      data: `${HEAD}<workbook xmlns="${MAIN}" xmlns:r="${REL}"><sheets>${sheets.map((s, i) => `<sheet name="${escapeXml(s.name)}" sheetId="${i + 1}" r:id="rId${i + 1}"/>`).join("")}</sheets></workbook>`,
    },
    {
      name: "xl/_rels/workbook.xml.rels",
      data:
        `${HEAD}<Relationships xmlns="${PKG}/relationships">` +
        sheets.map((_, i) => `<Relationship Id="rId${i + 1}" Type="${REL}/worksheet" Target="${sheetPath(i)}"/>`).join("") +
        `<Relationship Id="rId${sheets.length + 1}" Type="${REL}/styles" Target="styles.xml"/></Relationships>`,
    },
    { name: "xl/styles.xml", data: STYLES_XML },
    ...sheets.map((s, i) => ({ name: `xl/${sheetPath(i)}`, data: sheetXml(s) })),
  ]);
}
