import type { UndoLabelNamesInput } from "@repo/sdk";

import { useUndoLabelNames } from "~/api/label.mutations";
import { notifyFailure } from "~/lib/notify";

export function useUndoNaming(): (named: UndoLabelNamesInput) => void {
  const { mutateAsync } = useUndoLabelNames();
  return (named) => {
    mutateAsync(named).catch((error: unknown) => {
      notifyFailure(error, "CHANGE.NOT_SAVED");
    });
  };
}
