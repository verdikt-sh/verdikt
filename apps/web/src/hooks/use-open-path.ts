import type { OpenWith } from "@repo/sdk";
import { exceptionCodeOf } from "@repo/sdk/exception-codes";
import { useQueryClient } from "@tanstack/react-query";

import { useOpenFile } from "~/api/open-in.mutations";
import { useOpenIn } from "~/api/open-in.queries";
import { useTaskList } from "~/api/task.queries";
import { useShowInReader } from "~/hooks/use-show-in-reader";
import { hostPlatform, orpc } from "~/lib/host";
import { notify, notifyFailure, notifyWithAction } from "~/lib/notify";
import { describeMenu } from "~/lib/open-in-menu";
import { everyTask } from "~/lib/task-cache";

export type PathTarget = {
  path: string;
  line: number | null;
  column: number | null;
};

export type OpenPath = {
  root: string | null;
  actionOf: (target: PathTarget) => string | undefined;
  open: (target: PathTarget) => void;
};

const PROGRAM_REFUSED = "OPEN_IN.PROGRAM_REFUSED";
const SHOWS_IN_READER = "shows it in the reader";

export type OpenInEditor = {
  name: string | undefined;
  open: (path: string) => void;
};

export function fileNameOf(path: string): string {
  return path.split("/").at(-1) ?? path;
}

export function useDefaultEditorName(): string | undefined {
  const items = useOpenIn().data?.items;
  return items === undefined
    ? undefined
    : describeMenu(items).defaultEditorName;
}

export function fileManagerName(): string {
  return hostPlatform === "darwin" ? "Finder" : "Files";
}

export function revealLabel(): string {
  return hostPlatform === "darwin" ? "Show in Finder" : "Show in folder";
}

function openerName(using: OpenWith | null, editor: string): string {
  if (using === "default-app") return "the default app";
  if (using === "file-manager") return fileManagerName();
  return editor;
}

export function useOpenFileWith(
  taskId: string,
): (path: string, using: OpenWith | null) => void {
  const openIn = useOpenIn();
  const openFile = useOpenFile();
  const name = describeMenu(openIn.data?.items ?? []).defaultEditorName;
  const open = (path: string, using: OpenWith | null): void => {
    void openFile.mutateAsync({ taskId, path, with: using }).then(
      (result) => {
        if (result.outcome === "not-found") {
          notify("OPEN_IN.FILE_NOT_FOUND", { path });
        }
      },
      (error: unknown) => {
        if (exceptionCodeOf(error) === PROGRAM_REFUSED) {
          notifyWithAction(PROGRAM_REFUSED, {
            values: { reveal: revealLabel() },
            onAction: () => {
              open(path, "file-manager");
            },
          });
          return;
        }
        notifyFailure(error, {
          code: "UNEXPECTED",
          values: { name: openerName(using, name) },
        });
      },
    );
  };
  return open;
}

export function useOpenInEditor(taskId: string): OpenInEditor {
  const openIn = useOpenIn();
  const open = useOpenFileWith(taskId);
  const name = describeMenu(openIn.data?.items ?? []).defaultEditorName;
  return {
    name: openIn.data === undefined ? undefined : name,
    open: (path) => {
      open(path, null);
    },
  };
}

export function pathInWorktree(path: string, root: string): string | null {
  const top = root.replace(/\/+$/u, "");
  const relative = path.startsWith(`${top}/`)
    ? path.slice(top.length + 1)
    : path;
  if (relative.startsWith("/")) return null;
  const segments: string[] = [];
  for (const segment of relative.split("/")) {
    if (segment === "..") {
      if (segments.pop() === undefined) return null;
    } else if (segment !== "" && segment !== ".") {
      segments.push(segment);
    }
  }
  return segments.join("/");
}

export function useOpenPath(taskId: string): OpenPath {
  const list = useTaskList().data;
  const task = (list === undefined ? [] : everyTask(list)).find(
    ({ id }) => id === taskId,
  );
  const hasReader = list?.tasks.some(({ id }) => id === taskId) ?? true;
  const root = task?.worktree.path ?? null;
  const editor = useOpenInEditor(taskId);
  const show = useShowInReader();
  const queryClient = useQueryClient();
  return {
    root,
    actionOf: () => (hasReader ? SHOWS_IN_READER : undefined),
    open: (target) => {
      const path =
        root === null ? target.path : pathInWorktree(target.path, root);
      if (path === null) {
        notify("OPEN_IN.FILE_NOT_FOUND", { path: target.path });
        return;
      }
      if (!hasReader) {
        editor.open(path);
        return;
      }
      void queryClient
        .query(
          orpc.document.checkPaths.queryOptions({
            input: { taskId, paths: [path] },
          }),
        )
        .then(
          ({ paths }) => {
            const kind = paths[0]?.kind ?? null;
            if (kind === null) {
              notify("OPEN_IN.FILE_NOT_FOUND", { path });
            } else if (kind === "other") {
              editor.open(path);
            } else {
              show(
                target.line === null
                  ? { path }
                  : { path, lines: String(target.line) },
              );
            }
          },
          (error: unknown) => {
            notifyFailure(error, "UNEXPECTED");
          },
        );
    },
  };
}
