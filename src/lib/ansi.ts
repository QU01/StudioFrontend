// Texto de terminal → trozos con estilo. Sólo colores y énfasis (SGR); el resto de secuencias se descarta.
// Devuelve datos, no HTML: quien pinta usa <span> de React y el texto queda siempre escapado.

export interface AnsiChunk {
  text: string;
  color?: string;
  background?: string;
  bold?: boolean;
  dim?: boolean;
  italic?: boolean;
  underline?: boolean;
}

const BASE = ["#7D8794", "#F28B82", "#86EFAC", "#F5C26B", "#8FB1F5", "#D7A6F5", "#7FD8E8", "#E2E4E7"];
const BRIGHT = ["#98A2AF", "#FCA5A5", "#A7F3C4", "#FCD34D", "#A9C4FF", "#E9C5FF", "#A5F3FC", "#FFFFFF"];
const SEQUENCE = /\u001b\[([0-9;?]*)([ -/]*[@-~])|\u001b\][^\u0007\u001b]*(?:\u0007|\u001b\\)|\u001b[@-Z\\-_]/g;

function indexed(n: number): string | undefined {
  if (n < 8) return BASE[n];
  if (n < 16) return BRIGHT[n - 8];
  if (n < 232) {
    const v = n - 16;
    const c = (x: number) => (x === 0 ? 0 : 55 + x * 40);
    return `rgb(${c(Math.floor(v / 36))},${c(Math.floor(v / 6) % 6)},${c(v % 6)})`;
  }
  if (n < 256) return `rgb(${8 + (n - 232) * 10},${8 + (n - 232) * 10},${8 + (n - 232) * 10})`;
  return undefined;
}

function apply(style: Omit<AnsiChunk, "text">, params: string): Omit<AnsiChunk, "text"> {
  const codes = params === "" ? [0] : params.split(";").map((x) => Number(x) || 0);
  let next = { ...style };
  for (let i = 0; i < codes.length; i += 1) {
    const c = codes[i];
    if (c === 0) next = {};
    else if (c === 1) next.bold = true;
    else if (c === 2) next.dim = true;
    else if (c === 3) next.italic = true;
    else if (c === 4) next.underline = true;
    else if (c === 22) next = { ...next, bold: undefined, dim: undefined };
    else if (c === 23) next.italic = undefined;
    else if (c === 24) next.underline = undefined;
    else if (c >= 30 && c <= 37) next.color = BASE[c - 30];
    else if (c >= 90 && c <= 97) next.color = BRIGHT[c - 90];
    else if (c === 39) next.color = undefined;
    else if (c >= 40 && c <= 47) next.background = BASE[c - 40] + "55";
    else if (c >= 100 && c <= 107) next.background = BRIGHT[c - 100] + "55";
    else if (c === 49) next.background = undefined;
    else if (c === 38 || c === 48) {
      let value: string | undefined;
      if (codes[i + 1] === 5) {
        value = indexed(codes[i + 2] ?? 0);
        i += 2;
      } else if (codes[i + 1] === 2) {
        value = `rgb(${codes[i + 2] ?? 0},${codes[i + 3] ?? 0},${codes[i + 4] ?? 0})`;
        i += 4;
      }
      if (c === 38) next.color = value;
      else next.background = value;
    }
  }
  return next;
}

/** Un `\r` sin salto de línea vuelve al principio y escribe encima: así quedan las barras de progreso. */
export function collapseCarriageReturns(text: string): string {
  if (!text.includes("\r")) return text;
  return text
    .replace(/\r+\n/g, "\n")
    .split("\n")
    .map((line) => {
      if (!line.includes("\r")) return line;
      let shown = "";
      for (const part of line.split("\r")) shown = part + shown.slice(part.length);
      return shown;
    })
    .join("\n");
}

export function parseAnsi(raw: string): AnsiChunk[] {
  const text = collapseCarriageReturns(raw);
  const chunks: AnsiChunk[] = [];
  let style: Omit<AnsiChunk, "text"> = {};
  let last = 0;
  for (const match of text.matchAll(SEQUENCE)) {
    if (match.index > last) chunks.push({ ...style, text: text.slice(last, match.index) });
    if (match[2] === "m") style = apply(style, match[1]);
    last = match.index + match[0].length;
  }
  if (last < text.length) chunks.push({ ...style, text: text.slice(last) });
  return chunks;
}
