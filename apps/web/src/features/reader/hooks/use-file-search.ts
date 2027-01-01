import { useDeferredValue, useState } from "react";

import type { FileIconKind } from "~/components/ui/document-thumbnail";
import { useSearchedWorktreeFiles } from "~/features/reader/api/file.queries";
import { opensWhere } from "~/features/reader/lib/opens-where";
import type { PathTarget } from "~/features/reader/lib/reader-document";
import { formatAge } from "~/lib/age";
import type { DocumentStay } from "~/lib/document-stay";
import { filesOf, type VersionedDocument } from "~/lib/document-versions";
import {
  createFileSearch,
  type FileSearch,
  fuzzyMatch,
} from "~/lib/fuzzy-match";
import { iconKindOf } from "~/lib/icon-kind";
import { keptFileSearch, rememberFileSearch } from "~/lib/task-panels";

export type TaskFile = {
  document: VersionedDocument;
  age: string;
  stay: DocumentStay | null;
};

type FilesRead = {
  readAt: Date;
  stays: ReadonlyMap<string, DocumentStay>;
};

export type FileOption = {
  path: string;
  label: string;
  positions: readonly number[];
  age: string | null;
  icon: FileIconKind;
  target: PathTarget;
  document: VersionedDocument | null;
  stay: DocumentStay | null;
};

type SearchedFiles = {
  listId: string;
  documents: readonly TaskFile[];
  taskId: string;
  ready: boolean;
  onOpen: (option: FileOption) => void;
  onWarm: () => void;
  keepsQuery?: boolean;
};

export type FileSearchState = {
  query: string;
  searched: string;
  searching: boolean;
  artifacts: readonly FileOption[];
  worktree: readonly FileOption[];
  total: number;
  selected: number;
  select: (index: number) => void;
  change: (query: string) => void;
  onKeyDown: (event: React.KeyboardEvent) => void;
};

type Indexed = { files: readonly string[]; key: string; search: FileSearch };

const NO_FILES: readonly string[] = [];

const NO_POSITIONS: readonly number[] = [];

let indexed: Indexed | null = null;

function worktreeSearch(
  files: readonly string[],
  documents: readonly TaskFile[],
): FileSearch {
  const versions = documents.flatMap(({ document }) => filesOf(document));
  const key = versions.join("\n");
  if (indexed?.files === files && indexed.key === key) return indexed.search;
  const excluded = new Set(versions);
  const search = createFileSearch(files.filter((path) => !excluded.has(path)));
  indexed = { files, key, search };
  return search;
}

function documentOptions(
  documents: readonly TaskFile[],
  query: string,
): FileOption[] {
  const option = (
    { document, age, stay }: TaskFile,
    positions: readonly number[],
  ) => ({
    path: document.front.path,
    label: document.name,
    positions,
    age,
    icon: document.front.document.kind,
    target: "tab" as const,
    document,
    stay,
  });
  if (query === "") {
    return documents.map((file) => option(file, NO_POSITIONS));
  }
  return documents
    .flatMap((file) => {
      const match = fuzzyMatch(query, file.document.name);
      return match === null ? [] : [{ file, match }];
    })
    .toSorted((a, b) => b.match.score - a.match.score)
    .map(({ file, match }) => option(file, match.positions));
}

export function taskFilesOf(
  documents: readonly VersionedDocument[],
  { readAt, stays }: FilesRead,
): TaskFile[] {
  return documents.map((document) => ({
    document,
    age: formatAge(new Date(document.front.document.modifiedAt), readAt),
    stay: stays.get(document.front.path) ?? null,
  }));
}

export function isOpen(
  { path, document }: FileOption,
  openTabs: readonly string[],
): boolean {
  const files = document === null ? [path] : filesOf(document);
  return openTabs.some((tab) => files.includes(tab));
}

export function optionId(listId: string, index: number): string {
  return `${listId}-${index}`;
}

export function useFileSearch({
  listId,
  documents,
  taskId,
  ready,
  onOpen,
  onWarm,
  keepsQuery = false,
}: SearchedFiles): FileSearchState {
  const [typed, setTyped] = useState(() =>
    keepsQuery ? keptFileSearch(taskId) : "",
  );
  const write = (next: string): void => {
    setTyped(next);
    setSelected(0);
    if (keepsQuery) rememberFileSearch(taskId, next);
  };
  const [selected, setSelected] = useState(0);
  const query = useDeferredValue(typed).trim();
  const searching = query !== "";
  const files = useSearchedWorktreeFiles({ taskId, ready }, searching);
  const artifacts = documentOptions(documents, query);
  const found = searching
    ? worktreeSearch(files ?? NO_FILES, documents).search(query)
    : { matches: [], total: 0 };
  const worktree: FileOption[] = found.matches.map((match) => ({
    path: match.path,
    label: match.path,
    positions: match.positions,
    age: null,
    icon: iconKindOf(match.path),
    target: opensWhere(match.path),
    document: null,
    stay: null,
  }));
  const options = [...artifacts, ...worktree];
  const shown = Math.min(selected, Math.max(0, options.length - 1));

  const move = (step: number): void => {
    if (options.length === 0) return;
    const next = (shown + step + options.length) % options.length;
    setSelected(next);
    document
      .getElementById(optionId(listId, next))
      ?.scrollIntoView({ block: "nearest" });
    onWarm();
  };

  const onKeyDown = (event: React.KeyboardEvent): void => {
    switch (event.key) {
      case "ArrowDown":
      case "ArrowUp": {
        event.preventDefault();
        move(event.key === "ArrowDown" ? 1 : -1);
        return;
      }
      case "Enter": {
        const option = options[searching ? shown : 0];
        if (option === undefined) return;
        event.preventDefault();
        onOpen(option);
        return;
      }
      case "Escape": {
        if (typed === "") return;
        event.preventDefault();
        write("");
        return;
      }
      default: {
        return;
      }
    }
  };

  return {
    query: typed,
    searched: query,
    searching,
    artifacts,
    worktree,
    total: found.total,
    selected: shown,
    select: setSelected,
    change: write,
    onKeyDown,
  };
}
