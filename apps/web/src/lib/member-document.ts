import type { Document, MemberDocument, TaskRun } from "@repo/sdk";
import { filedDocumentIn } from "@repo/sdk/variant-path";

import {
  type VersionedDocument,
  versionedDocumentsOf,
} from "~/lib/document-versions";
import { pathInTaskFolder } from "~/lib/task-folder";

const INITIAL_PROMPT = "task.md";

const NO_RUNS: readonly TaskRun[] = [];

const NO_VARIANT_DOCUMENTS: readonly Document[] = [];

function isInitialPrompt(path: string): boolean {
  return path === INITIAL_PROMPT || pathInTaskFolder(path) === INITIAL_PROMPT;
}

function nameOf(path: string): string {
  return path.split("/").at(-1) ?? path;
}

function toDocument(document: MemberDocument): Document {
  const name = nameOf(document.path);
  const inFolder = pathInTaskFolder(document.path) ?? "";
  return {
    name: filedDocumentIn(inFolder) === null ? name : inFolder,
    path: document.path,
    kind: document.kind,
    title: document.title ?? name,
    excerpt: document.excerpt ?? "",
    modifiedAt: document.updatedAt,
    initialPrompt: isInitialPrompt(document.path),
    fingerprint: null,
  };
}

function mostRecentFirst(left: Document, right: Document) {
  return (
    Date.parse(right.modifiedAt) - Date.parse(left.modifiedAt) ||
    left.path.localeCompare(right.path)
  );
}

export function toDocuments(documents: readonly MemberDocument[]): Document[] {
  return documents.map(toDocument).toSorted(mostRecentFirst);
}

export function openCommentsOf(
  documents: readonly MemberDocument[],
): ReadonlyMap<string, number> {
  return new Map(
    documents.map((document) => [document.path, document.openComments]),
  );
}

export function memberDocumentsOf(
  documents: readonly MemberDocument[],
): VersionedDocument[] {
  return versionedDocumentsOf({
    documents: toDocuments(documents),
    variantDocuments: NO_VARIANT_DOCUMENTS,
    runs: NO_RUNS,
    openComments: openCommentsOf(documents),
  });
}

export function firstNameOf(name: string): string {
  return name.trim().split(/\s+/u)[0] ?? name;
}
