/**
 * Markdown ⇄ JSON del artículo (10-09, PUB-10).
 *
 * `toMarkdown(doc)` serializa el JSON tiptap con `MarkdownSerializer` de
 * prosemirror-markdown (necesita el esquema: se construye con `getSchema` a partir
 * de las mismas extensiones del editor, sin DOM). Los nodos propios viajan como
 * bloques cercados con un info-string reservado:
 *
 *   ```quasar-widget      ```quasar-dashboard      ```quasar-artifact
 *   { ...attrs }          { ...attrs }             { ...attrs }
 *   ```                   ```                      ```
 *
 * y la imagen como `![alt](src "caption")` seguida, en la línea siguiente, de la
 * directiva SIN HTML `::quasar-image {"upload_id":…, "width":…, "height":…}` (los
 * atributos que el servidor exige y que `![]()` no puede transportar).
 *
 * `fromMarkdown(md)` recorre los tokens de markdown-it y construye JSON tiptap:
 * títulos (nivel acotado a 4), párrafos, listas, cita, código (los cercos
 * `quasar-*` vuelven a ser nodos propios), separador, imágenes (nodo `image`
 * SÓLO si `src` cuelga del `/media/` propio Y trae la directiva con `upload_id`;
 * si no, el servidor la rechazaría, así que queda como párrafo con enlace) y
 * marcas bold/italic/strike/code/link. Subrayado no tiene sintaxis Markdown y se
 * exporta como texto plano. Fidelidad pragmática, no ida y vuelta perfecta.
 */
import { getSchema, type JSONContent } from "@tiptap/core";
import { Node as PMNode, type Schema } from "@tiptap/pm/model";
import { MarkdownSerializer, type MarkdownSerializerState } from "prosemirror-markdown";
import MarkdownIt, { type MarkdownIt as MarkdownItInstance, type Token } from "markdown-it";
import { buildExtensions, isAllowedHref } from "@/components/blog/extensions";

// ── Esquema ──────────────────────────────────────────────────────────────────
let cachedSchema: Schema | null = null;

/** Esquema del artículo (idéntico al del editor), construido una sola vez. */
export function articleSchema(): Schema {
  if (!cachedSchema) cachedSchema = getSchema(buildExtensions());
  return cachedSchema;
}

// ── Exportación ──────────────────────────────────────────────────────────────
export const DIRECTIVE_FENCES = {
  widgetEmbed: "quasar-widget",
  dashboardEmbed: "quasar-dashboard",
  artifactCard: "quasar-artifact",
} as const;

const FENCE_TO_NODE: Record<string, keyof typeof DIRECTIVE_FENCES> = {
  "quasar-widget": "widgetEmbed",
  "quasar-dashboard": "dashboardEmbed",
  "quasar-artifact": "artifactCard",
};

export const IMAGE_DIRECTIVE = "::quasar-image";

function fenceFor(text: string): string {
  const runs = text.match(/`{3,}/g);
  return runs ? runs.sort()[runs.length - 1] + "`" : "```";
}

function writeFenced(state: MarkdownSerializerState, node: PMNode, info: string, body: string): void {
  const fence = fenceFor(body);
  state.write(`${fence}${info}\n`);
  state.text(body, false);
  state.write(`\n${fence}`);
  state.closeBlock(node);
}

function escapeTitle(s: string): string {
  return s.replace(/"/g, '\\"');
}

const serializer = new MarkdownSerializer(
  {
    paragraph(state, node) {
      state.renderInline(node);
      state.closeBlock(node);
    },
    heading(state, node) {
      state.write(`${"#".repeat(Number(node.attrs.level) || 1)} `);
      state.renderInline(node, false);
      state.closeBlock(node);
    },
    blockquote(state, node) {
      state.wrapBlock("> ", null, node, () => state.renderContent(node));
    },
    codeBlock(state, node) {
      writeFenced(state, node, typeof node.attrs.language === "string" ? node.attrs.language : "", node.textContent);
    },
    horizontalRule(state, node) {
      state.write("---");
      state.closeBlock(node);
    },
    bulletList(state, node) {
      state.renderList(node, "  ", () => "- ");
    },
    orderedList(state, node) {
      const start = typeof node.attrs.start === "number" ? node.attrs.start : 1;
      const maxW = String(start + node.childCount - 1).length;
      const space = " ".repeat(maxW + 2);
      state.renderList(node, space, (i) => {
        const n = String(start + i);
        return `${" ".repeat(maxW - n.length)}${n}. `;
      });
    },
    listItem(state, node) {
      state.renderContent(node);
    },
    hardBreak(state, node, parent, index) {
      for (let i = index + 1; i < parent.childCount; i++) {
        if (parent.child(i).type !== node.type) {
          state.write("\\\n");
          return;
        }
      }
    },
    text(state, node) {
      state.text(node.text ?? "");
    },
    image(state, node) {
      const alt = typeof node.attrs.alt === "string" ? node.attrs.alt : "";
      const src = typeof node.attrs.src === "string" ? node.attrs.src : "";
      const caption = typeof node.attrs.caption === "string" ? node.attrs.caption : "";
      state.write(
        `![${state.esc(alt)}](${src.replace(/[()]/g, "\\$&")}${caption ? ` "${escapeTitle(caption)}"` : ""})`,
      );
      const meta = {
        upload_id: node.attrs.upload_id ?? null,
        width: node.attrs.width ?? null,
        height: node.attrs.height ?? null,
      };
      state.write(`\n${IMAGE_DIRECTIVE} ${JSON.stringify(meta)}`);
      state.closeBlock(node);
    },
    widgetEmbed(state, node) {
      writeFenced(state, node, DIRECTIVE_FENCES.widgetEmbed, JSON.stringify(node.attrs, null, 2));
    },
    dashboardEmbed(state, node) {
      writeFenced(state, node, DIRECTIVE_FENCES.dashboardEmbed, JSON.stringify(node.attrs, null, 2));
    },
    artifactCard(state, node) {
      writeFenced(state, node, DIRECTIVE_FENCES.artifactCard, JSON.stringify(node.attrs, null, 2));
    },
  },
  {
    bold: { open: "**", close: "**", mixable: true, expelEnclosingWhitespace: true },
    italic: { open: "*", close: "*", mixable: true, expelEnclosingWhitespace: true },
    strike: { open: "~~", close: "~~", mixable: true, expelEnclosingWhitespace: true },
    // Sin sintaxis Markdown: el texto sale plano.
    underline: { open: "", close: "", mixable: true },
    link: {
      open: "[",
      close(_state, mark) {
        const href = typeof mark.attrs.href === "string" ? mark.attrs.href : "";
        return `](${href.replace(/[()"]/g, "\\$&")})`;
      },
      mixable: true,
    },
    code: {
      open(_state, _mark, parent, index) {
        return backticksFor(parent.child(index), -1);
      },
      close(_state, _mark, parent, index) {
        return backticksFor(parent.child(index - 1), 1);
      },
      escape: false,
    },
  },
  { hardBreakNodeName: "hardBreak", strict: false },
);

function backticksFor(node: PMNode, side: -1 | 1): string {
  const ticks = /`+/g;
  let len = 0;
  if (node.isText && node.text) {
    let m: RegExpExecArray | null;
    while ((m = ticks.exec(node.text))) len = Math.max(len, m[0].length);
  }
  let result = len > 0 && side > 0 ? " `" : "`";
  for (let i = 0; i < len; i++) result += "`";
  if (len > 0 && side < 0) result += " ";
  return result;
}

/** JSON tiptap → Markdown. Lanza si el documento no encaja en el esquema. */
export function toMarkdown(doc: JSONContent): string {
  const node = PMNode.fromJSON(articleSchema(), doc);
  return serializer.serialize(node, { tightLists: true });
}

// ── Importación ──────────────────────────────────────────────────────────────
export interface FromMarkdownOptions {
  /** Prefijo absoluto de `/media/` del Django propio; sin él ninguna imagen se importa como nodo. */
  mediaPrefix?: string;
}

type Mark = { type: string; attrs?: Record<string, unknown> };

interface Container {
  type: string;
  attrs?: Record<string, unknown>;
  content: JSONContent[];
}

let cachedMd: MarkdownItInstance | null = null;

function markdownIt(): MarkdownItInstance {
  if (!cachedMd) {
    cachedMd = new MarkdownIt("default", { html: false, linkify: true, breaks: false, typographer: false });
    // Las tablas no existen en el esquema: como texto plano son párrafos legibles.
    cachedMd.disable("table");
  }
  return cachedMd;
}

function parseJsonObject(raw: string): Record<string, unknown> | null {
  try {
    const value = JSON.parse(raw) as unknown;
    return value && typeof value === "object" && !Array.isArray(value) ? (value as Record<string, unknown>) : null;
  } catch {
    return null;
  }
}

function textNode(text: string, marks: Mark[]): JSONContent {
  const node: JSONContent = { type: "text", text };
  if (marks.length) node.marks = marks.map((m) => ({ ...m }));
  return node;
}

function linkParagraphText(alt: string, src: string, marks: Mark[]): JSONContent {
  const label = alt.trim() || src;
  const linkMarks = isAllowedHref(src) ? [...marks.filter((m) => m.type !== "link"), { type: "link", attrs: { href: src } }] : marks;
  return textNode(label, linkMarks);
}

/**
 * Convierte los hijos inline de un bloque en una lista de bloques: normalmente
 * uno (`blockType`), pero una imagen importable es un nodo de bloque y parte el
 * párrafo en [antes, image, después].
 */
function inlineToBlocks(
  children: Token[],
  blockType: string,
  blockAttrs: Record<string, unknown> | undefined,
  mediaPrefix: string | undefined,
): JSONContent[] {
  const blocks: JSONContent[] = [];
  let current: JSONContent[] = [];
  const marks: Mark[] = [];
  let unlinked = 0;

  const flush = (force: boolean) => {
    if (current.length > 0 || force) {
      const block: JSONContent = { type: blockType };
      if (blockAttrs) block.attrs = blockAttrs;
      if (current.length) block.content = current;
      blocks.push(block);
    }
    current = [];
  };
  const pushText = (text: string, extra: Mark[] = marks) => {
    if (!text) return;
    const last = current[current.length - 1];
    // Fusiona con el texto anterior si comparte marcas (menos nodos, mismo resultado).
    if (last && last.type === "text" && JSON.stringify(last.marks ?? []) === JSON.stringify(extra.map((m) => ({ ...m })))) {
      last.text = (last.text ?? "") + text;
      return;
    }
    current.push(textNode(text, extra));
  };
  const popMark = (type: string) => {
    const idx = marks.map((m) => m.type).lastIndexOf(type);
    if (idx >= 0) marks.splice(idx, 1);
  };

  for (let i = 0; i < children.length; i++) {
    const tok = children[i];
    switch (tok.type) {
      case "text":
        pushText(tok.content);
        break;
      case "softbreak":
        pushText(" ");
        break;
      case "hardbreak":
        current.push({ type: "hardBreak" });
        break;
      case "strong_open":
        marks.push({ type: "bold" });
        break;
      case "strong_close":
        popMark("bold");
        break;
      case "em_open":
        marks.push({ type: "italic" });
        break;
      case "em_close":
        popMark("italic");
        break;
      case "s_open":
        marks.push({ type: "strike" });
        break;
      case "s_close":
        popMark("strike");
        break;
      case "code_inline":
        // `code` excluye al resto de marcas en el esquema de tiptap.
        pushText(tok.content, [{ type: "code" }]);
        break;
      case "link_open": {
        const href = String(tok.attrGet("href") ?? "");
        // Esquemas no permitidos (javascript:, ftp:): el texto queda sin enlace.
        if (href && isAllowedHref(href)) marks.push({ type: "link", attrs: { href } });
        else unlinked += 1;
        break;
      }
      case "link_close":
        if (unlinked > 0) unlinked -= 1;
        else popMark("link");
        break;
      case "image": {
        const src = String(tok.attrGet("src") ?? "");
        const alt = tok.content ?? "";
        const title = String(tok.attrGet("title") ?? "");
        let meta: Record<string, unknown> | null = null;
        // Directiva en la línea siguiente: softbreak + text "::quasar-image {…}".
        const nextBreak = children[i + 1];
        const nextText = children[i + 2];
        if (nextBreak?.type === "softbreak" && nextText?.type === "text" && nextText.content.startsWith(IMAGE_DIRECTIVE)) {
          meta = parseJsonObject(nextText.content.slice(IMAGE_DIRECTIVE.length).trim());
          i += 2;
        }
        const uploadId = typeof meta?.upload_id === "number" ? meta.upload_id : null;
        if (mediaPrefix && src.startsWith(mediaPrefix) && uploadId !== null) {
          flush(false);
          blocks.push({
            type: "image",
            attrs: {
              src,
              upload_id: uploadId,
              alt,
              width: typeof meta?.width === "number" ? meta.width : null,
              height: typeof meta?.height === "number" ? meta.height : null,
              caption: title,
            },
          });
        } else {
          current.push(linkParagraphText(alt, src, marks));
        }
        break;
      }
      case "html_inline":
        pushText(tok.content);
        break;
      default:
        if (tok.content) pushText(tok.content);
    }
  }
  flush(blocks.length === 0);
  return blocks;
}

function fencedNode(info: string, body: string): JSONContent | null {
  const type = FENCE_TO_NODE[info.trim()];
  if (!type) return null;
  const attrs = parseJsonObject(body);
  if (!attrs) return null;
  return { type, attrs: { schema: 1, ...attrs } };
}

function codeBlock(language: string, body: string): JSONContent {
  const text = body.replace(/\n$/, "");
  const node: JSONContent = { type: "codeBlock", attrs: { language: language || null } };
  if (text) node.content = [{ type: "text", text }];
  return node;
}

/** Markdown → JSON tiptap (siempre un `doc` con al menos un párrafo). */
export function fromMarkdown(md: string, opts: FromMarkdownOptions = {}): JSONContent {
  const tokens = markdownIt().parse(md.replace(/\r\n?/g, "\n"), {});
  const root: Container = { type: "doc", content: [] };
  const stack: Container[] = [root];
  const top = () => stack[stack.length - 1];
  // Bloque inline pendiente: el `inline` que sigue a `paragraph_open`/`heading_open`.
  let pending: { type: string; attrs?: Record<string, unknown> } | null = null;

  for (const tok of tokens) {
    switch (tok.type) {
      case "heading_open": {
        const level = Math.min(4, Math.max(1, Number(tok.tag.slice(1)) || 1));
        pending = { type: "heading", attrs: { level } };
        break;
      }
      case "paragraph_open":
        pending = { type: "paragraph" };
        break;
      case "inline": {
        const block = pending ?? { type: "paragraph" };
        pending = null;
        top().content.push(...inlineToBlocks(tok.children ?? [], block.type, block.attrs, opts.mediaPrefix));
        break;
      }
      case "heading_close":
      case "paragraph_close":
        if (pending) {
          // Bloque sin `inline` (vacío): lo conservamos como párrafo vacío.
          top().content.push(pending.attrs ? { type: pending.type, attrs: pending.attrs } : { type: pending.type });
          pending = null;
        }
        break;
      case "bullet_list_open":
        stack.push({ type: "bulletList", content: [] });
        break;
      case "ordered_list_open": {
        const start = Number(tok.attrGet("start") ?? 1) || 1;
        stack.push({ type: "orderedList", attrs: { start }, content: [] });
        break;
      }
      case "list_item_open":
        stack.push({ type: "listItem", content: [] });
        break;
      case "blockquote_open":
        stack.push({ type: "blockquote", content: [] });
        break;
      case "bullet_list_close":
      case "ordered_list_close":
      case "list_item_close":
      case "blockquote_close": {
        const done = stack.pop();
        if (!done || stack.length === 0) break;
        if (done.type === "listItem" && done.content.length === 0) done.content.push({ type: "paragraph" });
        if (done.type === "blockquote" && done.content.length === 0) done.content.push({ type: "paragraph" });
        if ((done.type === "bulletList" || done.type === "orderedList") && done.content.length === 0) break;
        const node: JSONContent = { type: done.type, content: done.content };
        if (done.attrs) node.attrs = done.attrs;
        top().content.push(node);
        break;
      }
      case "fence": {
        const custom = fencedNode(tok.info, tok.content);
        top().content.push(custom ?? codeBlock(tok.info.trim().split(/\s+/)[0] ?? "", tok.content));
        break;
      }
      case "code_block":
        top().content.push(codeBlock("", tok.content));
        break;
      case "hr":
        top().content.push({ type: "horizontalRule" });
        break;
      case "html_block": {
        const text = tok.content.trim();
        if (text) top().content.push({ type: "paragraph", content: [{ type: "text", text }] });
        break;
      }
      default:
        break;
    }
  }
  // Contenedores sin cerrar (Markdown malformado): se vuelcan en orden.
  while (stack.length > 1) {
    const done = stack.pop()!;
    if (done.content.length) top().content.push({ type: done.type, attrs: done.attrs, content: done.content });
  }
  if (root.content.length === 0) root.content.push({ type: "paragraph" });
  return { type: "doc", content: root.content };
}

/** Recuento de nodos por tipo (para diagnósticos y el harness). */
export function countNodes(doc: JSONContent): Record<string, number> {
  const out: Record<string, number> = {};
  const walk = (n: JSONContent) => {
    if (n.type) out[n.type] = (out[n.type] ?? 0) + 1;
    n.content?.forEach(walk);
  };
  walk(doc);
  return out;
}
