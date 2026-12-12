import {
  useExportRunning,
  useExportWork,
  useRevealExport,
} from "~/api/export.mutations";
import { notifyWithAction, notifyFailure } from "~/lib/notify";

export type ExportAction = { run: () => void; pending: boolean };

function failed(error: unknown): void {
  notifyFailure(error, "UNEXPECTED");
}

export function useExport(): ExportAction {
  const exportWork = useExportWork();
  const reveal = useRevealExport();
  const running = useExportRunning();
  return {
    pending: running,
    run: () => {
      if (running) {
        return;
      }
      exportWork.mutate(undefined, {
        onSuccess: ({ name, shownPath }) => {
          notifyWithAction("EXPORT.DONE", {
            values: { file: shownPath },
            onAction: () => {
              reveal.mutate({ name }, { onError: failed });
            },
          });
        },
        onError: failed,
      });
    },
  };
}
