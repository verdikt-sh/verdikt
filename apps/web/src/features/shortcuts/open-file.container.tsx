import { useShortcut } from "~/hooks/use-shortcut";
import { openFiles } from "~/lib/files-opener";
import { typingReady } from "~/lib/host";

export function OpenFileContainer() {
  useShortcut("open-file", () => {
    if (!openFiles()) typingReady();
  });
  return null;
}
