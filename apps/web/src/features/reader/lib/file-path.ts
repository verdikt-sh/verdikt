import type { DocumentKind } from "@repo/sdk";

import { pathInTaskFolder } from "~/lib/task-folder";

export function fileName(path: string): string {
  return path.slice(path.lastIndexOf("/") + 1);
}

export function shownPathOf(path: string): string {
  return pathInTaskFolder(path) ?? path;
}

export function kindsByPath(
  documents: readonly { path: string; kind: DocumentKind }[],
): ReadonlyMap<string, DocumentKind> {
  return new Map(documents.map(({ path, kind }) => [path, kind]));
}
