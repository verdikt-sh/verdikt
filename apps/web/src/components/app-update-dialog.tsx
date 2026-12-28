import type { PublishedRelease } from "@repo/sdk";

import { BreakingChangesList } from "~/components/breaking-changes-list";
import { ConfirmDialog, type ConfirmFocus } from "~/components/confirm-dialog";
import { openOutside } from "~/lib/open-outside";

type AppUpdateDialogProps = {
  release: PublishedRelease;
  focus: ConfirmFocus;
  onClose: () => void;
  onInstall: () => void;
};

export function AppUpdateDialog({
  release: { version, url, breaking },
  focus,
  onClose,
  onInstall,
}: AppUpdateDialogProps) {
  return (
    <ConfirmDialog
      title={`Restart to update to ${version}?`}
      description="Read what changes first. Verdikt closes, then opens again."
      confirmLabel="Restart to update"
      variant="default"
      focus={focus}
      other={{
        label: "Release notes",
        onPick: () => {
          openOutside(url);
        },
      }}
      onClose={onClose}
      onConfirm={onInstall}
    >
      <BreakingChangesList {...breaking} />
    </ConfirmDialog>
  );
}
