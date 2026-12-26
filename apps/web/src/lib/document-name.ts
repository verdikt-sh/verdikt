import { filedDocumentIn, variantPathOf } from "@repo/sdk/variant-path";

import { pathInTaskFolder } from "~/lib/task-folder";

const CHANGED_IN_TASK_FOLDER = /^documents\//u;

export function fileInFolder(name: string): string {
  return filedDocumentIn(name)?.file ?? name;
}

export function documentNameOf(path: string): string | null {
  const written = variantPathOf(path);
  const name =
    written === null
      ? fileInFolder(pathInTaskFolder(path) ?? "")
      : (written.file ?? "").replace(CHANGED_IN_TASK_FOLDER, "");
  return name === "" || name.includes("/") ? null : name;
}

export function sameDocument(path: string, other: string): boolean {
  const name = documentNameOf(path);
  return name !== null && name === documentNameOf(other);
}
