import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { analyze } from "@/components/logo-image";
import { sniffLogo } from "@/lib/logo";
import { THEMES, themeOf } from "@/lib/themes";

const css = readFileSync("src/app/themes.css", "utf8");

function colors(theme: string) {
  const block = css.split(`[data-theme="${theme}"] {`)[1]?.split("}")[0] ?? "";
  return Object.fromEntries([...block.matchAll(/--color-([\w-]+): (#[0-9a-f]{6});/g)].map((m) => [m[1], m[2]]));
}

function luminance(hex: string) {
  const [r, g, b] = [1, 3, 5].map((i) => {
    const c = parseInt(hex.slice(i, i + 2), 16) / 255;
    return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}
function contrast(a: string, b: string) {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
}

describe("temas de cores", () => {
  it.each(THEMES.map((t) => t.value))("%s: textos com contraste de pelo menos 4,5:1", (theme) => {
    const c = colors(theme);
    expect(Object.keys(c)).toHaveLength(22);
    const pairs: [string, string][] = [
      ["#ffffff", c["emerald-600"]], // botão principal
      ["#ffffff", c["emerald-700"]],
      [c["emerald-50"], c["emerald-950"]], // menu
      ["#f4bd50", c["emerald-950"]],
      [c["emerald-700"], "#ffffff"], // links
      [c["emerald-700"], c["emerald-50"]],
      [c["emerald-800"], c["emerald-100"]],
      [c["slate-400"], c["slate-50"]], // dicas
      [c["slate-500"], c["slate-50"]],
      [c["slate-900"], c["slate-50"]],
    ];
    for (const [a, b] of pairs) expect(contrast(a, b), `${a} sobre ${b}`).toBeGreaterThanOrEqual(4.5);
  });

  it("tema desconhecido volta ao padrão", () => {
    expect(themeOf("neon")).toBe("pinho");
    expect(themeOf(null)).toBe("pinho");
    expect(themeOf("oceano")).toBe("oceano");
  });
});

describe("logo", () => {
  it("reconhece o formato pelo conteúdo e recusa o resto", () => {
    const bytes = (...b: number[]) => Uint8Array.from(b);
    expect(sniffLogo(bytes(0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0))).toBe("image/png");
    expect(sniffLogo(bytes(0xff, 0xd8, 0xff, 0xe0))).toBe("image/jpeg");
    expect(sniffLogo(Buffer.from("RIFF0000WEBPVP8 "))).toBe("image/webp");
    expect(sniffLogo(Buffer.from("<svg onload='alert(1)'>"))).toBeNull();
    expect(sniffLogo(Buffer.from("RIFF0000WAVE"))).toBeNull();
    expect(sniffLogo(bytes())).toBeNull();
  });

  function image(width: number, height: number, bg: number[], ink: number[], x: number, y: number) {
    const data = new Uint8ClampedArray(width * height * 4);
    for (let i = 0; i < width * height; i++) data.set(i === y * width + x ? ink : bg, i * 4);
    return { data, width, height };
  }

  it("corta as sobras brancas ou transparentes", () => {
    const box = { x: 3, y: 2, w: 1, h: 1 };
    expect(analyze(image(6, 5, [255, 255, 255, 255], [200, 0, 0, 255], 3, 2))).toEqual({ box, light: false });
    expect(analyze(image(6, 5, [0, 0, 0, 0], [200, 0, 0, 255], 3, 2))).toEqual({ box, light: false });
  });

  it("logo branca com fundo transparente é marcada como clara, e imagem toda branca não some", () => {
    expect(analyze(image(6, 5, [0, 0, 0, 0], [255, 255, 255, 255], 3, 2)).light).toBe(true);
    expect(analyze(image(4, 4, [255, 255, 255, 255], [255, 255, 255, 255], 0, 0)).box).toEqual({ x: 0, y: 0, w: 4, h: 4 });
  });
});
