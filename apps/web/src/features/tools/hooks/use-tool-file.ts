import type { ShowToolFileInput } from "@repo/sdk";

import { useShowToolFile } from "~/api/tool.mutations";
import { fileManagerName, useDefaultEditorName } from "~/hooks/use-open-path";
import { notifyFailure } from "~/lib/notify";
import type { ListedTool } from "~/lib/tool-ref";

type ToolFile = {
  editor: string | null;
  fileManager: string;
  open: () => void;
  show: () => void;
};

export function useToolFile({ tool, repoId }: ListedTool): ToolFile {
  const editor = useDefaultEditorName() ?? null;
  const showFile = useShowToolFile();
  const fileManager = fileManagerName();
  const showWith = (program: ShowToolFileInput["with"], name: string): void => {
    showFile.mutate(
      { repoId, name: tool.name, file: tool.file, with: program },
      {
        onError: (error) => {
          notifyFailure(error, { code: "UNEXPECTED", values: { name } });
        },
      },
    );
  };
  return {
    editor,
    fileManager,
    open: () => {
      showWith("editor", editor ?? "your editor");
    },
    show: () => {
      showWith("file-manager", fileManager);
    },
  };
}
