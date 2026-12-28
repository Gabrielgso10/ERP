/** Maior lado da logo gravada. Sobra para tela de alta definição e impressão térmica. */
const MAX_SIDE = 512;
/** Maior lado usado para analisar a imagem antes de cortar as sobras. */
const WORK_SIDE = 1200;

/**
 * Prepara a logo no navegador: aceita qualquer formato que ele abra (inclusive SVG e foto grande do
 * celular), corta as bordas vazias, reduz e devolve um PNG leve.
 * Logo clara com fundo transparente ganha um fundo escuro, senão sumiria no branco.
 */
export async function prepareLogo(file: File): Promise<Blob> {
  const url = URL.createObjectURL(file);
  try {
    const img = new Image();
    img.src = url;
    await img.decode();
    // SVG sem tamanho definido chega com largura zero em alguns navegadores.
    const w = img.naturalWidth || WORK_SIDE;
    const h = img.naturalHeight || WORK_SIDE;
    const vector = file.type === "image/svg+xml";
    const scale = vector ? WORK_SIDE / Math.max(w, h) : Math.min(1, WORK_SIDE / Math.max(w, h));
    const work = canvas(w * scale, h * scale);
    work.ctx.drawImage(img, 0, 0, work.el.width, work.el.height);

    const { box, light } = analyze(work.ctx.getImageData(0, 0, work.el.width, work.el.height));
    const shrink = Math.min(1, MAX_SIDE / Math.max(box.w, box.h));
    const pad = light ? Math.round(Math.max(box.w, box.h) * shrink * 0.08) : 0;
    const out = canvas(box.w * shrink + pad * 2, box.h * shrink + pad * 2);
    if (light) {
      out.ctx.fillStyle = "#1f2430";
      out.ctx.fillRect(0, 0, out.el.width, out.el.height);
    }
    out.ctx.imageSmoothingQuality = "high";
    out.ctx.drawImage(work.el, box.x, box.y, box.w, box.h, pad, pad, out.el.width - pad * 2, out.el.height - pad * 2);
    return await new Promise((resolve, reject) =>
      out.el.toBlob((b) => (b ? resolve(b) : reject(new Error("Falha ao converter a imagem"))), "image/png"),
    );
  } finally {
    URL.revokeObjectURL(url);
  }
}

function canvas(width: number, height: number) {
  const el = document.createElement("canvas");
  el.width = Math.max(1, Math.round(width));
  el.height = Math.max(1, Math.round(height));
  return { el, ctx: el.getContext("2d", { willReadFrequently: true })! };
}

type Pixels = Pick<ImageData, "data" | "width" | "height">;

/** Área com desenho (ignora transparente e branco das bordas) e se a logo é clara com fundo transparente. */
export function analyze({ data, width, height }: Pixels) {
  let transparent = 0;
  let solid = 0;
  let bright = 0;
  for (let i = 0; i < data.length; i += 4) {
    if (data[i + 3] < 24) transparent++;
    else {
      solid++;
      if (Math.min(data[i], data[i + 1], data[i + 2]) > 215) bright++;
    }
  }
  const light = transparent > (width * height) / 20 && solid > 0 && bright / solid > 0.85;

  let [x0, y0, x1, y1] = [width, height, -1, -1];
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const i = (y * width + x) * 4;
      const empty = data[i + 3] < 24 || (!light && Math.min(data[i], data[i + 1], data[i + 2]) > 246);
      if (empty) continue;
      if (x < x0) x0 = x;
      if (x > x1) x1 = x;
      if (y < y0) y0 = y;
      if (y > y1) y1 = y;
    }
  }
  const box = x1 < 0 ? { x: 0, y: 0, w: width, h: height } : { x: x0, y: y0, w: x1 - x0 + 1, h: y1 - y0 + 1 };
  return { box, light };
}
