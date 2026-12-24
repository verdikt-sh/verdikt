import { Injectable } from "@nestjs/common";
import { isBareCommand } from "@repo/core/libs/text/bare-command";
import {
  type Document,
  type DocumentHead,
  type DocumentReading,
} from "@repo/core/modules/document/domain/document/document.types";

const TITLE_LENGTH = 120;
const EXCERPT_LENGTH = 300;
const HEAD_BYTES = 4096;

const FRONT_MATTER =
  /^---[ \t]*\r?\n(?:[\s\S]*?\r?\n)?(?:---|\.\.\.)[ \t]*(?:\r?\n|$)/;
const UNCLOSED_FRONT_MATTER = /^---[ \t]*\r?\n/;
const FENCE = /^ {0,3}(?:```|~~~)/;
const ATX_HEADING = /^ {0,3}#{1,6}(?:[ \t]+(.*?))?(?:[ \t]+#+)?[ \t]*$/;
const RULE = /^ {0,3}(?:(?:-[ \t]*){3,}|(?:\*[ \t]*){3,}|(?:_[ \t]*){3,})$/;
const LINE_MARKS =
  /^[ \t]*(?:>[ \t]?)*[ \t]*(?:(?:[-*+]|\d+[.)])[ \t]+)?(?:\[[ xX]\][ \t]+)?/;
const QUOTE_MARKS = /^[ \t]*(?:>[ \t]?)+/;
const TABLE_DELIMITER = /^[ \t:|-]+$/;
const CELL_END = /(?<!\\)\|/;
const CELL_SEPARATOR = " · ";
const IMAGE = /!\[([^\]]*)\]\([^)]*\)/g;
const LINK = /\[([^\]]*)\]\([^)]*\)/g;
const INLINE_CODE = /`([^`]*)`/g;
const STRONG = /(\*\*|__|~~)(.+?)\1/g;
const EMPHASIS = /(^|[^\w*])[*_](?=\S)(.+?)(?<=\S)[*_](?=[^\w*]|$)/g;
const TAG = /<[^>]*(?:>|$)/g;

const COMMENT = /<!--[\s\S]*?(?:-->|$)/g;
const HIDDEN_ELEMENTS =
  /<(script|style|template|noscript)\b[\s\S]*?(?:<\/\1\s*>|$)/gi;
const HEAD_ELEMENT = /<head\b[\s\S]*?(?:<\/head\s*>|$)/i;
const TITLE_ELEMENT = /<title\b[^>]*>([\s\S]*?)(?:<\/title\s*>|$)/i;
const H1_ELEMENT = /<h1\b[^>]*>([\s\S]*?)<\/h1\s*>/i;
const NAMED_ENTITIES: ReadonlyMap<string, string> = new Map([
  ["amp", "&"],
  ["lt", "<"],
  ["gt", ">"],
  ["quot", '"'],
  ["apos", "'"],
  ["nbsp", " "],
  ["mdash", "—"],
  ["ndash", "–"],
  ["hellip", "…"],
  ["rsquo", "’"],
  ["lsquo", "‘"],
  ["rdquo", "”"],
  ["ldquo", "“"],
]);
const ENTITY = /&(#x[\da-f]+|#\d+|[a-z]+);/gi;

interface Reading {
  title: string | null;
  excerpt: string;
}

@Injectable()
export class DocumentListDomainService {
  public readonly headBytes: number = HEAD_BYTES;

  public of(heads: readonly DocumentHead[]): Document[] {
    return heads
      .filter((head) => !this.isCommandAlone(head))
      .map((head) => this.toDocument(head))
      .toSorted((one, other) => this.compare(one, other));
  }

  public reading(
    file: Pick<DocumentHead, "kind" | "name" | "head" | "initialPrompt">,
  ): DocumentReading {
    const reading = this.readingOfKind(file);
    return {
      kind: file.kind,
      title: this.cut(reading.title ?? file.name, TITLE_LENGTH),
      excerpt: this.cut(reading.excerpt, EXCERPT_LENGTH),
    };
  }

  public isCommandAlone({
    initialPrompt,
    head,
  }: Pick<DocumentHead, "initialPrompt" | "head">): boolean {
    return initialPrompt && isBareCommand(head);
  }

  private readingOfKind(
    file: Pick<DocumentHead, "kind" | "head" | "initialPrompt">,
  ): Reading {
    if (file.kind === "markdown") {
      return this.readMarkdown(file.head, file.initialPrompt);
    }
    if (file.kind === "html") return this.readHtml(file.head);
    return { title: null, excerpt: "" };
  }

  private toDocument(file: DocumentHead): Document {
    return {
      name: file.name,
      path: file.path,
      ...this.reading(file),
      modifiedAt: file.modifiedAt,
      initialPrompt: file.initialPrompt,
    };
  }

  private compare(one: Document, other: Document): number {
    const age = other.modifiedAt.getTime() - one.modifiedAt.getTime();
    if (age !== 0) {
      return age;
    }
    if (one.name === other.name) {
      return 0;
    }
    return one.name < other.name ? -1 : 1;
  }

  private readMarkdown(head: string, initialPrompt: boolean): Reading {
    let title: string | null = null;
    let lines: string[] = [];
    let fenced = false;
    let cells: string[] | null = null;
    const source = this.withoutFrontMatter(head).split(/\r?\n/);
    for (const [index, line] of source.entries()) {
      const inTable =
        cells !== null || this.isTableDelimiter(source[index + 1] ?? "");
      if (!fenced && inTable && line.includes("|")) {
        cells = [...(cells ?? []), ...this.cellsOf(line)];
        continue;
      }
      if (cells !== null) {
        lines.push(cells.join(CELL_SEPARATOR));
        cells = null;
      }
      if (FENCE.test(line)) {
        fenced = !fenced;
        continue;
      }
      if (fenced || RULE.test(line)) {
        continue;
      }
      const heading = ATX_HEADING.exec(line);
      const text = this.markdownText(
        heading === null ? line : (heading[1] ?? ""),
      );
      if (heading !== null && title === null && text !== "") {
        title = text;
        lines = [];
        continue;
      }
      lines.push(text);
    }
    if (cells !== null) {
      lines.push(cells.join(CELL_SEPARATOR));
    }
    if (title === null && initialPrompt) {
      return this.titledByFirstLine(lines);
    }
    return { title, excerpt: this.collapse(lines.join(" ")) };
  }

  private isTableDelimiter(line: string): boolean {
    const row = line.replace(QUOTE_MARKS, "");
    return TABLE_DELIMITER.test(row) && row.includes("|") && row.includes("-");
  }

  private cellsOf(line: string): string[] {
    if (this.isTableDelimiter(line)) {
      return [];
    }
    return line
      .replace(QUOTE_MARKS, "")
      .split(CELL_END)
      .map((cell) => this.markdownText(cell).replaceAll(String.raw`\|`, "|"))
      .filter((cell) => cell !== "");
  }

  private titledByFirstLine(lines: readonly string[]): Reading {
    const first = lines.findIndex((line) => line !== "");
    const line = lines[first];
    if (line === undefined) {
      return { title: null, excerpt: "" };
    }
    const title = this.cut(line, TITLE_LENGTH);
    return {
      title,
      excerpt: this.collapse(
        [line.slice(title.length), ...lines.slice(first + 1)].join(" "),
      ),
    };
  }

  private withoutFrontMatter(head: string): string {
    const closed = FRONT_MATTER.exec(head);
    if (closed !== null) {
      return head.slice(closed[0].length);
    }
    return UNCLOSED_FRONT_MATTER.test(head) ? "" : head;
  }

  private markdownText(line: string): string {
    return this.collapse(
      line
        .replace(LINE_MARKS, "")
        .replaceAll(IMAGE, "$1")
        .replaceAll(LINK, "$1")
        .replaceAll(INLINE_CODE, "$1")
        .replaceAll(STRONG, "$2")
        .replaceAll(EMPHASIS, "$1$2")
        .replaceAll(TAG, " "),
    );
  }

  private readHtml(head: string): Reading {
    const visible = head
      .replaceAll(COMMENT, " ")
      .replaceAll(HIDDEN_ELEMENTS, " ");
    const titleElement = TITLE_ELEMENT.exec(visible);
    const named =
      titleElement === null ? "" : this.htmlText(titleElement[1] ?? "");
    let body = visible.replace(HEAD_ELEMENT, " ").replace(TITLE_ELEMENT, " ");
    let title = named === "" ? null : named;
    if (title === null) {
      const h1 = H1_ELEMENT.exec(body);
      const heading = h1 === null ? "" : this.htmlText(h1[1] ?? "");
      if (h1 !== null && heading !== "") {
        title = heading;
        body = body.replace(H1_ELEMENT, " ");
      }
    }
    const text = this.htmlText(body);
    const excerpt =
      title !== null && text.startsWith(title)
        ? text.slice(title.length).trimStart()
        : text;
    return { title, excerpt };
  }

  private htmlText(html: string): string {
    return this.collapse(
      html
        .replaceAll(TAG, " ")
        .replaceAll(ENTITY, (entity: string, name: string) =>
          this.decode(entity, name),
        ),
    );
  }

  private decode(entity: string, name: string): string {
    if (name.startsWith("#")) {
      const hex = name[1] === "x" || name[1] === "X";
      const code = Number.parseInt(name.slice(hex ? 2 : 1), hex ? 16 : 10);
      return code > 0 && code <= 0x10_ff_ff
        ? String.fromCodePoint(code)
        : entity;
    }
    return NAMED_ENTITIES.get(name.toLowerCase()) ?? entity;
  }

  private collapse(text: string): string {
    return text.replaceAll(/\s+/g, " ").trim();
  }

  private cut(text: string, length: number): string {
    const characters = Array.from(text);
    return characters.length <= length
      ? text
      : characters.slice(0, length).join("").trimEnd();
  }
}
