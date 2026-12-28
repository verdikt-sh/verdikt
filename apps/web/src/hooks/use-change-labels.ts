import type { SetLabelsInput } from "@repo/sdk";

import { useSetLabels } from "~/api/label.mutations";
import type { Space } from "~/lib/in-space";
import { notifySaveRefused } from "~/lib/notify";

export function useChangeLabels(
  space: Space,
): (change: SetLabelsInput) => void {
  const { mutateAsync } = useSetLabels(space);
  return (change) => {
    mutateAsync(change).catch(notifySaveRefused);
  };
}
