import { crc32, deflateRaw } from "node:zlib";
import { promisify } from "node:util";

const deflate = promisify(deflateRaw);

export type ZipEntry = { name: string; data: string | Buffer };

/** Monta um ZIP comum (sem ZIP64: até 65 mil arquivos e 4 GB), usado no .xlsx e no pacote do contador. */
export async function buildZip(entries: ZipEntry[]): Promise<Buffer> {
  if (entries.length > 0xffff) throw new Error("Arquivos demais para um ZIP.");
  const parts: Buffer[] = [];
  const directory: Buffer[] = [];
  let offset = 0;
  for (const entry of entries) {
    const name = Buffer.from(entry.name, "utf8");
    const data = Buffer.isBuffer(entry.data) ? entry.data : Buffer.from(entry.data, "utf8");
    const packed = await deflate(data);
    // Campos comuns ao cabeçalho do arquivo e ao diretório central.
    const common = Buffer.alloc(26);
    common.writeUInt16LE(20, 0); // versão mínima
    common.writeUInt16LE(0x0800, 2); // nome em UTF-8
    common.writeUInt16LE(8, 4); // deflate
    common.writeUInt16LE(0, 6); // hora
    common.writeUInt16LE(0x21, 8); // 01/01/1980: o mesmo conteúdo gera sempre o mesmo arquivo
    common.writeUInt32LE(crc32(data), 10);
    common.writeUInt32LE(packed.length, 14);
    common.writeUInt32LE(data.length, 18);
    common.writeUInt16LE(name.length, 22);
    parts.push(Buffer.from([0x50, 0x4b, 3, 4]), common, name, packed);

    const tail = Buffer.alloc(14);
    tail.writeUInt32LE(offset, 10);
    directory.push(Buffer.from([0x50, 0x4b, 1, 2, 20, 0]), common, tail, name);
    offset += 30 + name.length + packed.length;
  }
  const central = Buffer.concat(directory);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(entries.length, 8);
  end.writeUInt16LE(entries.length, 10);
  end.writeUInt32LE(central.length, 12);
  end.writeUInt32LE(offset, 16);
  return Buffer.concat([...parts, central, end]);
}
