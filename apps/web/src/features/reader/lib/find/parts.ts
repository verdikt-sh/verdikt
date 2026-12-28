import { shownValue } from "@repo/passage/frontmatter";

import type { ParsedDocument } from "~/features/reader/lib/markdown/block";

export function sourceLines(text: string): string[] {
  return text.replace(/\n$/, "").split("\n");
}

export function rowParts(parsed: ParsedDocument): string[] {
  const blocks = parsed.blocks.map((block) => block.text);
  if (parsed.frontmatter.length === 0) return blocks;
  const frontmatter = parsed.frontmatter
    .flatMap((field) => [field.key, shownValue(field)])
    .join("\n");
  return [frontmatter, ...blocks];
}
