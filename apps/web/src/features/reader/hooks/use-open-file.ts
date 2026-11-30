import { opensWhere } from "~/features/reader/lib/opens-where";
import type { PathTarget } from "~/features/reader/lib/reader-document";
import { useOpenInEditor } from "~/hooks/use-open-path";
import { useShowInReader } from "~/hooks/use-show-in-reader";

export type FileToOpen = {
  path: string;
  lines?: string;
  target?: PathTarget;
};

export function useOpenFile(taskId: string): (file: FileToOpen) => void {
  const show = useShowInReader();
  const editor = useOpenInEditor(taskId);
  return ({ path, lines, target }) => {
    if ((target ?? opensWhere(path)) === "editor") {
      editor.open(path);
      return;
    }
    show(lines === undefined ? { path } : { path, lines });
  };
}
