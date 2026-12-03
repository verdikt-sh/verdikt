import { frontmatterOf } from "~/features/reader/lib/markdown/frontmatter";
import { markdownParser } from "~/lib/markdown-parser";

const parser = markdownParser();

export function copiedHtml(source: string): string {
  return parser.render(frontmatterOf(source).body);
}
