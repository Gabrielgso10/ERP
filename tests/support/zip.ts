import { crc32, inflateRawSync } from "node:zlib";

/** Lê um ZIP pelo diretório central, como fazem o Excel e o Windows, conferindo tamanho e CRC. */
export function readZip(buf: Buffer): Map<string, Buffer> {
  const end = buf.lastIndexOf(Buffer.from([0x50, 0x4b, 5, 6]));
  if (end < 0) throw new Error("ZIP sem fim de diretório");
  const files = new Map<string, Buffer>();
  let p = buf.readUInt32LE(end + 16);
  for (let i = 0; i < buf.readUInt16LE(end + 10); i++) {
    if (buf.readUInt32LE(p) !== 0x02014b50) throw new Error("Entrada inválida");
    const [crc, packed, size] = [buf.readUInt32LE(p + 16), buf.readUInt32LE(p + 20), buf.readUInt32LE(p + 24)];
    const [n, extra, comment, at] = [buf.readUInt16LE(p + 28), buf.readUInt16LE(p + 30), buf.readUInt16LE(p + 32), buf.readUInt32LE(p + 42)];
    const name = buf.toString("utf8", p + 46, p + 46 + n);
    const start = at + 30 + buf.readUInt16LE(at + 26) + buf.readUInt16LE(at + 28);
    const body = inflateRawSync(buf.subarray(start, start + packed));
    if (body.length !== size || crc32(body) !== crc) throw new Error(`${name} corrompido`);
    files.set(name, body);
    p += 46 + n + extra + comment;
  }
  return files;
}

/** Linhas de uma aba, só com os valores. */
export function sheetRows(files: Map<string, Buffer>, sheetName: string): string[][] {
  const unescape = (s: string) => s.replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&amp;/g, "&");
  const names = [...files.get("xl/workbook.xml")!.toString().matchAll(/<sheet name="([^"]*)"/g)].map((m) => unescape(m[1]));
  const index = names.indexOf(sheetName);
  if (index < 0) throw new Error(`Aba ${sheetName} não existe: ${names.join(", ")}`);
  const xml = files.get(`xl/worksheets/sheet${index + 1}.xml`)!.toString();
  return [...xml.matchAll(/<row [^>]*>([^]*?)<\/row>/g)].map((r) =>
    [...r[1].matchAll(/<c [^>]*?(?:\/>|>([^]*?)<\/c>)/g)].map((c) => unescape((c[1] ?? "").replace(/<[^>]+>/g, ""))),
  );
}
