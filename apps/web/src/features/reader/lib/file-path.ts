import type { DocumentKind } from "@repo/sdk";

import { documentNameOf } from "~/lib/document-name";
import type { VersionedDocument } from "~/lib/document-versions";
import { pathInTaskFolder } from "~/lib/task-folder";

export function fileName(path: string): string {
  return path.slice(path.lastIndexOf("/") + 1);
}

export function shownPathOf(path: string): string {
  return documentNameOf(path) ?? pathInTaskFolder(path) ?? path;
}

export function kindsOfFiles(
  documents: readonly VersionedDocument[],
): ReadonlyMap<string, DocumentKind> {
  return new Map(
    documents
      .flatMap(({ versions }) => versions)
      .flatMap(({ files, document }) =>
        files.map((path) => [path, document.kind]),
      ),
  );
}
