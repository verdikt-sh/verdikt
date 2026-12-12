import type { DocumentKind } from "@repo/sdk";

import type { FileIconKind } from "~/components/ui/document-thumbnail";
import { pathInTaskFolder } from "~/lib/task-folder";

const MARKDOWN = /\.(?:md|markdown)$/i;

const HTML = /\.html?$/i;

export function fileName(path: string): string {
  return path.slice(path.lastIndexOf("/") + 1);
}

export function shownPathOf(path: string): string {
  return pathInTaskFolder(path) ?? path;
}

export function iconKindOf(path: string): FileIconKind {
  if (MARKDOWN.test(path)) return "markdown";
  if (HTML.test(path)) return "html";
  return "text";
}

export function kindsByPath(
  documents: readonly { path: string; kind: DocumentKind }[],
): ReadonlyMap<string, DocumentKind> {
  return new Map(documents.map(({ path, kind }) => [path, kind]));
}
