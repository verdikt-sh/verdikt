import type { Document } from "@repo/sdk";

import { useCheckPaths } from "~/features/reader/api/file.queries";
import { useOpenFile } from "~/features/reader/hooks/use-open-file";
import { lineRangeText } from "~/features/reader/lib/line-range";
import { editorLabel, targetOfKind } from "~/features/reader/lib/opens-where";
import type {
  ReaderLinks,
  ResolvedPath,
} from "~/features/reader/lib/reader-document";
import { useOpenInEditor } from "~/hooks/use-open-path";
import { openOutside } from "~/lib/open-outside";

type LinkedFiles = {
  taskId: string;
  documents: readonly Document[];
};

export function useReaderLinks({
  taskId,
  documents,
}: LinkedFiles): ReaderLinks {
  const checkPaths = useCheckPaths(taskId);
  const openFile = useOpenFile(taskId);
  const editorName = editorLabel(useOpenInEditor(taskId).name);

  const documentPath = (written: string): string | null =>
    documents.find((document) => document.name === written)?.path ?? null;
  const isDocument = (path: string): boolean =>
    documents.some((document) => document.path === path);

  return {
    resolvePaths: async (paths) => {
      const kinds = await checkPaths(paths);
      const resolved = new Map<string, ResolvedPath>();
      for (const path of paths) {
        const target = isDocument(path)
          ? "tab"
          : targetOfKind(kinds.get(path) ?? null);
        const real = target === null ? documentPath(path) : path;
        if (real === null) continue;
        resolved.set(path, { path: real, target: target ?? "tab" });
      }
      return resolved;
    },
    onOpenPath: ({ path, target }, lines) => {
      openFile({
        path,
        target,
        ...(lines === null ? {} : { lines: lineRangeText(lines) }),
      });
    },
    onOpenLink: openOutside,
    editorName,
  };
}
