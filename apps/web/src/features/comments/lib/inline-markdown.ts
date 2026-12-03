import { markdownParser } from "~/lib/markdown-parser";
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

const WRAPPERS: Readonly<Record<string, Wrapper>> = {
  strong_open: "strong",
  em_open: "em",
  s_open: "del",
  link_open: "link",
};

const parser = markdownParser();

type Frame = { open: Token | null; children: InlinePiece[] };

function closed(frame: Frame): InlinePiece[] {
  const { open, children } = frame;
  if (open === null) return children;
  const kind = WRAPPERS[open.type];
  if (kind === "link") {
    const href = String(open.attrGet("href") ?? "");
    return isOutsideLink(href) ? [{ kind, href, children }] : children;
  }
  return kind === undefined ? children : [{ kind, children }];
}

function piecesOfLine(line: string): InlinePiece[] {
  const children = parser.parseInline(line, {})[0]?.children ?? [];
  const stack: Frame[] = [{ open: null, children: [] }];
  const close = () => {
    const top = stack.pop();
    if (top !== undefined) stack.at(-1)?.children.push(...closed(top));
  };
  for (const token of children) {
    if (token.nesting === 1) {
      stack.push({ open: token, children: [] });
    } else if (token.nesting === -1) {
      if (stack.length > 1) close();
    } else if (token.content !== "") {
      const kind = token.type === "code_inline" ? "code" : "text";
      stack.at(-1)?.children.push({ kind, text: token.content });
    }
  }
  while (stack.length > 1) close();
  return stack[0]?.children ?? [];
}

export function inlinePieces(body: string): InlinePiece[] {
  return body.split("\n").flatMap((line, index) => {
    const pieces = line === "" ? [] : piecesOfLine(line);
    return index === 0 ? pieces : [{ kind: "text", text: "\n" }, ...pieces];
  });
}
