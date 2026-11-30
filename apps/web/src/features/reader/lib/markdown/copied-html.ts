import { frontmatterOf } from "~/features/reader/lib/markdown/frontmatter";
import { markdownParser } from "~/features/reader/lib/markdown/markdown-parser";

const parser = markdownParser();

export function copiedHtml(source: string): string {
  return parser.render(frontmatterOf(source).body);
}
