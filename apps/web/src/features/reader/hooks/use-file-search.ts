import type { DocumentKind } from "@repo/sdk";
import { useDeferredValue, useState } from "react";

import type { FileIconKind } from "~/components/ui/document-thumbnail";
import { useSearchedWorktreeFiles } from "~/features/reader/api/file.queries";
import { iconKindOf } from "~/features/reader/lib/file-path";
import {
  createFileSearch,
  type FileSearch,
  fuzzyMatch,
} from "~/features/reader/lib/fuzzy-match";
import { opensWhere } from "~/features/reader/lib/opens-where";
import type { PathTarget } from "~/features/reader/lib/reader-document";
import { keptFileSearch, rememberFileSearch } from "~/lib/task-panels";

export type TaskFile = {
  path: string;
  name: string;
  kind: DocumentKind;
  age: string;
};

export type FileOption = {
  path: string;
  label: string;
  positions: readonly number[];
  age: string | null;
  icon: FileIconKind;
  target: PathTarget;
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
  const key = documents.map((document) => document.path).join("\n");
  if (indexed?.files === files && indexed.key === key) return indexed.search;
  const excluded = new Set(documents.map((document) => document.path));
  const search = createFileSearch(files.filter((path) => !excluded.has(path)));
  indexed = { files, key, search };
  return search;
}

function documentOptions(
  documents: readonly TaskFile[],
  query: string,
): FileOption[] {
  const option = (document: TaskFile, positions: readonly number[]) => ({
    path: document.path,
    label: document.name,
    positions,
    age: document.age,
    icon: document.kind,
    target: "tab" as const,
  });
  if (query === "") {
    return documents.map((document) => option(document, NO_POSITIONS));
  }
  return documents
    .flatMap((document) => {
      const match = fuzzyMatch(query, document.name);
      return match === null ? [] : [{ document, match }];
    })
    .toSorted((a, b) => b.match.score - a.match.score)
    .map(({ document, match }) => option(document, match.positions));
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
