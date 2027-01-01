import { MoveDialog } from "~/features/settings/components/storage/move-dialog";
import { KeepLessDialog } from "~/features/settings/components/storage/storage-dialogs";
import type { KeepRuleChange } from "~/features/settings/hooks/use-keep-rule-change";
import { useStorageChange } from "~/features/settings/hooks/use-storage-change";
import { KIND_NAMES } from "~/features/settings/lib/device-kinds";
import type { StorageView } from "~/features/settings/lib/storage-view";
import { formatStoredBytes } from "~/lib/format";
import { notify } from "~/lib/notify";
import { THIS_DEVICE } from "~/lib/secret-place";

export function KeepDialogs({
  keep,
  view,
}: {
  keep: KeepRuleChange;
  view: StorageView;
}) {
  const change = useStorageChange();
  const { asked } = keep;
  if (asked === null) {
    return null;
  }
  const { preview, opener } = asked;
  if (asked.type === "move") {
    return (
      <MoveDialog
        name={asked.name}
        view={view}
        preview={preview}
        opener={opener}
        onClose={keep.close}
        onConfirm={(sendRestOf) => {
          for (const orgId of sendRestOf) {
            change.mutate({
              type: "choose",
              scope: orgId,
              keep: {},
              send: { side: true },
            });
          }
          keep.confirm();
        }}
      />
    );
  }
  const texts =
    asked.type === "reset"
      ? {
          title: `Use your default for ${view.name}?`,
          confirmLabel: "Remove and reset",
        }
      : {
          title: `Keep ${KIND_NAMES[asked.name].toLowerCase()} for less time?`,
          confirmLabel: "Remove and apply",
        };
  return (
    <KeepLessDialog
      {...texts}
      preview={preview}
      opener={opener}
      onClose={keep.close}
      onConfirm={() => {
        keep.confirm(() => {
          if (!preview.waits) {
            notify("DEVICE_STORAGE.REMOVED", {
              size: formatStoredBytes(preview.bytes),
              device: THIS_DEVICE.device,
            });
          }
        });
      }}
    />
  );
}
