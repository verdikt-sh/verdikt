import { markdownParser } from "@repo/passage/markdown-parser";

import { isOutsideLink } from "~/lib/open-outside";

type Token = ReturnType<
  ReturnType<typeof markdownParser>["parseInline"]
>[number];

export type InlinePiece =
  | { kind: "text"; text: string }
  | { kind: "code"; text: string }
  | { kind: "strong" | "em" | "del"; children: InlinePiece[] }
  | { kind: "link"; href: string; children: InlinePiece[] };

type Wrapper = Exclude<InlinePiece["kind"], "text" | "code">;

export type SourcePiece =
  | { kind: "text" | "marker"; text: string }
  | { kind: "code" | Wrapper; children: SourcePiece[] };

type ReadPiece =
  | { kind: "text"; text: string; shown: string }
  | { kind: "marker"; text: string }
  | { kind: "code"; shown: string; children: ReadPiece[] }
  | { kind: Exclude<Wrapper, "link">; children: ReadPiece[] }
  | { kind: "link"; href: string; children: ReadPiece[] };

type Frame = { open: Token | null; children: ReadPiece[] };

type Atom = "text" | "marker";

const WRAPPERS: Readonly<Record<string, Wrapper>> = {
  strong_open: "strong",
  em_open: "em",
  s_open: "del",
  link_open: "link",
};

const parser = markdownParser().disable("text_join");

function hrefOf(open: Token): string {
  return String(open.attrGet("href") ?? "");
}

function wrapperOf(open: Token): Wrapper | null {
  const kind = WRAPPERS[open.type] ?? null;
  if (kind === "link" && !isOutsideLink(hrefOf(open))) return null;
  return kind;
}

function tokensOf(line: string): Token[] {
  return parser.parseInline(line, {})[0]?.children ?? [];
}

function afterSpaces(line: string, from: number): number {
  let at = from;
  while (line[at] === " " || line[at] === "\t") at += 1;
  return at;
}

function inlineLinkEnd(line: string, from: number): number {
  if (!line.startsWith("](", from)) return -1;
  const { helpers } = parser;
  let at = afterSpaces(line, from + 2);
  const destination = helpers.parseLinkDestination(line, at, line.length);
  if (destination.ok) {
    at = destination.pos;
    const beforeTitle = at;
    at = afterSpaces(line, at);
    const title = helpers.parseLinkTitle(line, at, line.length);
    if (at < line.length && at !== beforeTitle && title.ok) {
      at = afterSpaces(line, title.pos);
    }
  }
  return line[at] === ")" ? at + 1 : -1;
}

class LineReader {
  private at = 0;
  private readonly stack: Frame[] = [{ open: null, children: [] }];

  constructor(private readonly line: string) {}

  read(): ReadPiece[] | null {
    for (const token of tokensOf(this.line)) {
      if (!this.readToken(token)) return null;
    }
    if (this.stack.length !== 1) return null;
    this.put("text", this.line.length);
    return this.stack[0]?.children ?? null;
  }

  private readToken(token: Token): boolean {
    switch (token.type) {
      case "text": {
        return this.insideAutolink()
          ? this.putShown(this.line.indexOf(">", this.at), token.content)
          : this.expect("text", token.content);
      }
      case "text_special": {
        return (
          this.line.startsWith(token.markup, this.at) &&
          this.putShown(this.at + token.markup.length, token.content)
        );
      }
      case "code_inline": {
        return this.readCode(token);
      }
      case "image": {
        return (
          this.expect("marker", "![") &&
          this.expect("text", token.content) &&
          this.put("marker", inlineLinkEnd(this.line, this.at))
        );
      }
      case "link_open": {
        this.stack.push({ open: token, children: [] });
        return this.expect("marker", token.markup === "autolink" ? "<" : "[");
      }
      case "link_close": {
        const end =
          token.markup === "autolink"
            ? this.at + 1
            : inlineLinkEnd(this.line, this.at);
        return this.put("marker", end) && this.close();
      }
      default: {
        return this.readEmphasis(token);
      }
    }
  }

  private readEmphasis(token: Token): boolean {
    if (token.nesting === 1 && WRAPPERS[token.type] !== undefined) {
      this.stack.push({ open: token, children: [] });
      return this.expect("marker", token.markup);
    }
    if (token.nesting === -1) {
      return this.expect("marker", token.markup) && this.close();
    }
    return false;
  }

  private readCode(token: Token): boolean {
    const fence = token.markup;
    const end = this.closingRun(fence);
    this.stack.push({ open: null, children: [] });
    const read =
      this.expect("marker", fence) &&
      this.put("text", end) &&
      this.expect("marker", fence);
    const code = this.stack.pop();
    if (code !== undefined) {
      this.stack.at(-1)?.children.push({
        kind: "code",
        shown: token.content,
        children: code.children,
      });
    }
    return read;
  }

  private closingRun(fence: string): number {
    const runs = /`+/gu;
    runs.lastIndex = this.at + fence.length;
    for (let run = runs.exec(this.line); run; run = runs.exec(this.line)) {
      if (run[0] === fence) return run.index;
    }
    return -1;
  }

  private insideAutolink(): boolean {
    return this.stack.at(-1)?.open?.markup === "autolink";
  }

  private close(): boolean {
    if (this.stack.length < 2) return false;
    const top = this.stack.pop();
    if (!top?.open) return false;
    const { open, children } = top;
    const kind = wrapperOf(open);
    let closed: ReadPiece[] = children;
    if (kind === "link") closed = [{ kind, href: hrefOf(open), children }];
    else if (kind !== null) closed = [{ kind, children }];
    this.stack.at(-1)?.children.push(...closed);
    return true;
  }

  private expect(kind: Atom, text: string): boolean {
    return (
      this.line.startsWith(text, this.at) &&
      this.put(kind, this.at + text.length)
    );
  }

  private put(kind: Atom, end: number): boolean {
    return this.take(end, (text) =>
      kind === "marker" ? { kind, text } : { kind, text, shown: text },
    );
  }

  private putShown(end: number, shown: string): boolean {
    return this.take(end, (text) => ({ kind: "text", text, shown }));
  }

  private take(end: number, pieceOf: (text: string) => ReadPiece): boolean {
    if (end < this.at || end > this.line.length) return false;
    if (end > this.at) {
      this.stack.at(-1)?.children.push(pieceOf(this.line.slice(this.at, end)));
    }
    this.at = end;
    return true;
  }
}

function readLine(line: string): ReadPiece[] {
  return (
    new LineReader(line).read() ?? [{ kind: "text", text: line, shown: line }]
  );
}

function byLine<P>(
  body: string,
  ofLine: (pieces: ReadPiece[]) => P[],
): (P | { kind: "text"; text: "\n" })[] {
  return body.split("\n").flatMap((line, index) => {
    const pieces = line === "" ? [] : ofLine(readLine(line));
    return index === 0
      ? pieces
      : [{ kind: "text", text: "\n" } as const, ...pieces];
  });
}

function joinText(pieces: readonly ReadPiece[]): ReadPiece[] {
  const joined: ReadPiece[] = [];
  for (const piece of pieces) {
    const last = joined.at(-1);
    if (piece.kind === "text" && last?.kind === "text") {
      joined[joined.length - 1] = {
        kind: "text",
        text: last.text + piece.text,
        shown: last.shown + piece.shown,
      };
    } else {
      joined.push(piece);
    }
  }
  return joined;
}

function shownPieces(pieces: readonly ReadPiece[]): InlinePiece[] {
  return joinText(pieces).flatMap((piece): InlinePiece[] => {
    switch (piece.kind) {
      case "marker": {
        return [];
      }
      case "text":
      case "code": {
        return piece.shown === ""
          ? []
          : [{ kind: piece.kind, text: piece.shown }];
      }
      case "link": {
        const { href } = piece;
        return [{ kind: "link", href, children: shownPieces(piece.children) }];
      }
      case "strong":
      case "em":
      case "del": {
        return [{ kind: piece.kind, children: shownPieces(piece.children) }];
      }
    }
  });
}

function asSource(piece: ReadPiece): SourcePiece {
  return "children" in piece
    ? { kind: piece.kind, children: piece.children.map(asSource) }
    : { kind: piece.kind, text: piece.text };
}

export function inlinePieces(body: string): InlinePiece[] {
  return byLine(body, shownPieces);
}

export function sourcePieces(body: string): SourcePiece[] {
  return byLine(body, (pieces) => pieces.map(asSource));
}
