import type { Env, Token } from "markdown-it";

import type { AnchorUnit } from "~/features/reader/lib/anchor/quote-anchor";
import { lineRangeText } from "~/features/reader/lib/line-range";
import type {
  Block,
  BlockBody,
  CalloutTone,
  LineSpan,
  OutlineEntry,
  ParsedDocument,
} from "~/features/reader/lib/markdown/block";
import {
  CHANGE_LANGUAGE,
  CHANGE_NOTES,
  isPathHeading,
  tableShape,
} from "~/features/reader/lib/markdown/conventions";
import { diffLines } from "~/features/reader/lib/markdown/diff-lines";
import {
  blockGap,
  type BlockShape,
  estimateHeight,
} from "~/features/reader/lib/markdown/estimate-height";
import {
  codeOf,
  fencePiece,
  languageOf,
} from "~/features/reader/lib/markdown/fence-piece";
import {
  fileReference,
  linkedPath,
} from "~/features/reader/lib/markdown/file-reference";
import { frontmatterOf } from "~/features/reader/lib/markdown/frontmatter";
import { markdownParser } from "~/features/reader/lib/markdown/markdown-parser";
import {
  createSlugger,
  type Slugger,
} from "~/features/reader/lib/markdown/slugger";
import { diffUnit, unitsOf } from "~/features/reader/lib/markdown/units";

type Heading = { level: number; text: string };

type Piece = {
  shape: BlockShape;
  body: BlockBody;
  lines: LineSpan;
  text: string;
  heading: Heading | null;
  units: readonly AnchorUnit[];
};

type Group = { first: Token; tokens: Token[] };

type Context = {
  slugger: Slugger;
  env: Env;
  paths: Set<string>;
  diagrams: number;
};

type Taken = { piece: Piece; next: number };

type References = {
  paths: Set<string>;
  folder: string;
  anchors: ReadonlySet<string>;
};

const OUTSIDE = /^(?:https?:|mailto:)/i;

const TONES: readonly CalloutTone[] = [
  "note",
  "tip",
  "important",
  "warning",
  "caution",
];

const markdown = markdownParser();

const escapeHtml = markdown.utils.escapeHtml;

const ALERT_TITLE = /markdown-alert-title">([^<]*)</;

function splitPath(path: string): { folder: string; name: string } {
  const cut = path.lastIndexOf("/") + 1;
  return { folder: path.slice(0, cut), name: path.slice(cut) };
}

function attributeOf(token: Token | undefined, name: string): string | null {
  const value = token?.attrGet(name) ?? null;
  return value === null ? null : String(value);
}

function codeInline(tokens: Token[], index: number): string {
  const token = tokens[index];
  const content = token?.content ?? "";
  const path = attributeOf(token, "data-path");
  if (path === null) return `<code>${escapeHtml(content)}</code>`;
  const lines = attributeOf(token, "data-lines");
  const { folder, name } = splitPath(path);
  const suffix = content.slice(path.length);
  const lineLabel =
    suffix === "" ? "" : `<span class="ln">${escapeHtml(suffix)}</span>`;
  const linesAttribute = lines === null ? "" : ` data-lines="${lines}"`;
  return `<code data-path="${escapeHtml(path)}"${linesAttribute}>${escapeHtml(folder)}<span class="nw">${escapeHtml(name)}${lineLabel}</span></code>`;
}

markdown.renderer.rules.code_inline = codeInline;

function withoutHref(token: Token): void {
  token.attrs = (token.attrs ?? []).filter(([name]) => name !== "href");
}

function markLink(token: Token, references: References): void {
  const href = attributeOf(token, "href") ?? "";
  if (OUTSIDE.test(href)) return;
  if (href.startsWith("#")) {
    let anchor: string;
    try {
      anchor = decodeURIComponent(href.slice(1));
    } catch {
      anchor = "";
    }
    if (!references.anchors.has(anchor)) withoutHref(token);
    return;
  }
  withoutHref(token);
  const path = linkedPath(href, references.folder);
  if (path === null) return;
  token.attrSet("data-path", path);
  references.paths.add(path);
}

function markReference(token: Token, references: References): void {
  const { paths } = references;
  if (token.type === "code_inline") {
    const reference = fileReference(token.content);
    if (reference === null) return;
    token.attrSet("data-path", reference.path);
    const { lines } = reference;
    if (lines !== null) token.attrSet("data-lines", lineRangeText(lines));
    paths.add(reference.path);
  } else if (token.type === "link_open") {
    markLink(token, references);
  }
}

function markReferences(
  tokens: readonly Token[],
  references: References,
): void {
  for (const token of tokens) {
    for (const child of token.children ?? []) {
      markReference(child, references);
    }
  }
}

function anchorsOf(tokens: readonly Token[]): Set<string> {
  const slugger = createSlugger();
  return new Set(
    tokens.flatMap((token, index) => {
      const inline = tokens[index + 1];
      return token.type === "heading_open" &&
        token.level === 0 &&
        inline?.type === "inline"
        ? [slugger.slug(inlineText(inline).trim())]
        : [];
    }),
  );
}

function groupsOf(tokens: readonly Token[]): Group[] {
  const groups: Group[] = [];
  let group: Group | null = null;
  let depth = 0;
  for (const token of tokens) {
    if (group === null) {
      group = { first: token, tokens: [] };
      groups.push(group);
    }
    group.tokens.push(token);
    depth += token.nesting;
    if (depth === 0) group = null;
  }
  return groups;
}

function inlineText(token: Token): string {
  return (token.children ?? [])
    .map((child) => {
      switch (child.type) {
        case "text":
        case "code_inline": {
          return child.content;
        }
        case "softbreak":
        case "hardbreak": {
          return " ";
        }
        default: {
          return "";
        }
      }
    })
    .join("");
}

function inlineTexts(group: readonly Token[]): string[] {
  return group
    .filter((token) => token.type === "inline")
    .map((token) => inlineText(token).trim());
}

function spanOf(token: Token): LineSpan {
  const [start = 0, end = start] = token.map ?? [];
  return [start, end];
}

function toneOf(markup: string): CalloutTone {
  return TONES.find((tone) => tone === markup.toLowerCase()) ?? "note";
}

function countDiagram(context: Context): number {
  context.diagrams += 1;
  return context.diagrams;
}

function headerTexts(group: readonly Token[]): string[] {
  return group.flatMap((token, index) => {
    const cell = group[index + 1];
    return token.type === "th_open" && cell?.type === "inline"
      ? [inlineText(cell)]
      : [];
  });
}

function render(group: readonly Token[], context: Context): string {
  return markdown.renderer.render([...group], markdown.options, context.env);
}

function headingLevel(token: Token): number {
  return Number(token.tag.slice(1));
}

function proseOf(group: Group, html: string): Piece {
  const { first, tokens } = group;
  const lines = spanOf(first);
  const text = inlineTexts(tokens).join("\n");
  const units = unitsOf(tokens);
  switch (first.type) {
    case "heading_open": {
      const level = headingLevel(first);
      return {
        shape: { kind: "heading", level },
        body: { kind: "prose", html },
        lines,
        text,
        heading: { level, text },
        units,
      };
    }
    case "bullet_list_open":
    case "ordered_list_open":
    case "blockquote_open": {
      const items = inlineTexts(tokens);
      const shape: BlockShape =
        first.type === "blockquote_open"
          ? { kind: "quote", paragraphs: items }
          : { kind: "list", items };
      return {
        shape,
        body: { kind: "prose", html },
        lines,
        text,
        heading: null,
        units,
      };
    }
    case "hr": {
      return {
        shape: { kind: "rule" },
        body: { kind: "prose", html },
        lines,
        text,
        heading: null,
        units,
      };
    }
    default: {
      return {
        shape: { kind: "paragraph", text: inlineTexts(tokens).join(" ") },
        body: { kind: "prose", html },
        lines,
        text,
        heading: null,
        units,
      };
    }
  }
}

function calloutText(html: string, text: string): string {
  const title = ALERT_TITLE.exec(html)?.[1];
  return title === undefined ? text : `${title}\n${text}`;
}

function pieceOf(group: Group, context: Context): Piece {
  const { first, tokens } = group;
  if (first.type === "fence" || first.type === "code_block") {
    const fence = fencePiece(first, () => countDiagram(context));
    return {
      ...fence,
      lines: spanOf(first),
      heading: null,
      units: fence.body.kind === "diagram" ? [] : unitsOf(tokens),
    };
  }
  const html = render(tokens, context);
  const lines = spanOf(first);
  const text = inlineTexts(tokens).join("\n");
  switch (first.type) {
    case "alert_open": {
      return {
        shape: { kind: "quote", paragraphs: inlineTexts(tokens) },
        body: { kind: "callout", tone: toneOf(first.markup), html },
        lines: [Math.max(0, lines[0] - 1), lines[1]],
        text: calloutText(html, text),
        heading: null,
        units: unitsOf(tokens),
      };
    }
    case "table_open": {
      const rows = tokens.filter((token) => token.type === "tr_open").length;
      return {
        shape: { kind: "table", rows },
        body: { kind: "table", html, ...tableShape(headerTexts(tokens)) },
        lines,
        text,
        heading: null,
        units: unitsOf(tokens),
      };
    }
    default: {
      return proseOf(group, html);
    }
  }
}

function changeHeadingHtml(heading: Heading): string {
  const { folder, name } = splitPath(heading.text);
  const tag = `h${Math.min(6, heading.level)}`;
  return `<${tag}><span class="dir">${escapeHtml(folder)}</span>${escapeHtml(name)}</${tag}>`;
}

function changeAt(groups: readonly Group[], context: Context): Taken | null {
  const [head, ...rest] = groups;
  if (head?.first.type !== "heading_open") return null;
  const path = inlineTexts(head.tokens).join("");
  if (!isPathHeading(path)) return null;
  const notes = rest.slice(0, CHANGE_NOTES + 1);
  const fenceAt = notes.findIndex(
    (group) => group.first.type !== "paragraph_open",
  );
  const fence = fenceAt === -1 ? null : notes[fenceAt];
  if (
    fence === undefined ||
    fence === null ||
    fence.first.type !== "fence" ||
    languageOf(fence.first) !== CHANGE_LANGUAGE
  ) {
    return null;
  }
  const noteGroups = notes.slice(0, fenceAt);
  const noteTexts = noteGroups.map((group) =>
    inlineTexts(group.tokens).join(" "),
  );
  const code = codeOf(fence.first);
  const diff = diffLines(code);
  const heading = { level: headingLevel(head.first), text: path };
  context.paths.add(path);
  return {
    piece: {
      shape: { kind: "change", notes: noteTexts, lines: diff.lines.length },
      body: {
        kind: "change",
        path,
        headingHtml: changeHeadingHtml(heading),
        notesHtml: noteGroups.map((group) => render(group.tokens, context)),
        diff: diff.lines,
        added: diff.added,
        removed: diff.removed,
      },
      lines: [spanOf(head.first)[0], spanOf(fence.first)[1]],
      text: [path, ...noteTexts, code].join("\n"),
      heading,
      units: [
        ...unitsOf(head.tokens),
        ...noteGroups.flatMap((group) => unitsOf(group.tokens)),
        diffUnit({ diff: diff.lines, lines: spanOf(fence.first) }),
      ],
    },
    next: fenceAt + 2,
  };
}

function outlineLevel(heading: Heading | null): 1 | 2 | 3 | null {
  const level = heading?.level ?? null;
  return level === 1 || level === 2 || level === 3 ? level : null;
}

export function parseDocument(text: string, folder = ""): ParsedDocument {
  const { fields, body } = frontmatterOf(text);
  const context: Context = {
    slugger: createSlugger(),
    env: {},
    paths: new Set(),
    diagrams: 0,
  };
  const tokens = markdown.parse(body, context.env);
  markReferences(tokens, {
    paths: context.paths,
    folder,
    anchors: anchorsOf(tokens),
  });
  const groups = groupsOf(tokens);
  const blocks: Block[] = [];
  const outline: OutlineEntry[] = [];
  let previous: BlockShape | null = null;
  for (let index = 0; index < groups.length;) {
    const group = groups[index];
    if (group === undefined) break;
    const change = changeAt(
      groups.slice(index, index + CHANGE_NOTES + 2),
      context,
    );
    const piece = change?.piece ?? pieceOf(group, context);
    index += change?.next ?? 1;
    const anchor =
      piece.heading === null ? null : context.slugger.slug(piece.heading.text);
    const level = outlineLevel(piece.heading);
    if (anchor !== null && level !== null) {
      outline.push({
        anchor,
        level,
        text: piece.heading?.text ?? "",
        block: blocks.length,
      });
    }
    const gap = blockGap(previous, piece.shape);
    blocks.push({
      ...piece.body,
      lines: piece.lines,
      height: estimateHeight(piece.shape) + gap,
      gap,
      text: piece.text,
      anchor,
      units: piece.units,
    });
    previous = piece.shape;
  }
  return { blocks, outline, frontmatter: fields, paths: [...context.paths] };
}
