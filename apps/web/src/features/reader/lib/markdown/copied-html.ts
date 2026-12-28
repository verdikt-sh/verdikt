import { frontmatterOf } from "@repo/passage/frontmatter";
import { markdownParser } from "@repo/passage/markdown-parser";

const parser = markdownParser();

export function copiedHtml(source: string): string {
  return parser.render(frontmatterOf(source).body);
}
