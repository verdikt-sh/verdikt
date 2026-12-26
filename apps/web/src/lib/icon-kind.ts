import type { FileIconKind } from "~/components/ui/document-thumbnail";

const MARKDOWN = /\.(?:md|markdown)$/i;

const HTML = /\.html?$/i;

export function iconKindOf(path: string): FileIconKind {
  if (MARKDOWN.test(path)) return "markdown";
  if (HTML.test(path)) return "html";
  return "text";
}
