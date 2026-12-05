import type { Document, MemberDocument } from "@repo/sdk";

import { pathInTaskFolder } from "~/lib/task-folder";

const INITIAL_PROMPT = "task.md";

function isInitialPrompt(path: string): boolean {
  return path === INITIAL_PROMPT || pathInTaskFolder(path) === INITIAL_PROMPT;
}

function nameOf(path: string): string {
  return path.split("/").at(-1) ?? path;
}

function kindOf(path: string): Document["kind"] {
  return path.toLowerCase().endsWith(".html") ? "html" : "markdown";
}

function toDocument(document: MemberDocument): Document {
  const name = nameOf(document.path);
  return {
    name,
    path: document.path,
    kind: kindOf(document.path),
    title: document.title ?? name,
    excerpt: document.excerpt ?? "",
    modifiedAt: document.updatedAt,
    addedAt: null,
    initialPrompt: isInitialPrompt(document.path),
  };
}

function initialPromptFirstThenRecent(left: Document, right: Document) {
  if (left.initialPrompt !== right.initialPrompt) {
    return left.initialPrompt ? -1 : 1;
  }
  return (
    Date.parse(right.modifiedAt) - Date.parse(left.modifiedAt) ||
    left.path.localeCompare(right.path)
  );
}

export function toDocuments(documents: readonly MemberDocument[]): Document[] {
  return documents.map(toDocument).toSorted(initialPromptFirstThenRecent);
}

export function openCommentsOf(
  documents: readonly MemberDocument[],
): ReadonlyMap<string, number> {
  return new Map(
    documents.map((document) => [document.path, document.openComments]),
  );
}

export function firstNameOf(name: string): string {
  return name.trim().split(/\s+/u)[0] ?? name;
}
