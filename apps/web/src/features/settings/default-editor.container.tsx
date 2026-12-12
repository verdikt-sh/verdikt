import type { OpenInItem } from "@repo/sdk";
import { useState } from "react";

import { useOpenIn } from "~/api/open-in.queries";
import { Page } from "~/components/app-shell/page";
import { useSaveOpenIn } from "~/features/settings/api/open-in.mutations";
import {
  OpenInList,
  type OpenInFormTarget,
  type RestoredCommand,
} from "~/features/settings/components/open-in-list";
import type { OpenInChange } from "~/features/settings/lib/open-in-list";
import { hostPlatform } from "~/lib/host";
import { notifySaveRefused, notifyUndoable } from "~/lib/notify";

export function DefaultEditorContainer() {
  const openIn = useOpenIn();
  const saveOpenIn = useSaveOpenIn();
  const [form, setForm] = useState<OpenInFormTarget | null>(null);
  const [restored, setRestored] = useState<RestoredCommand | null>(null);

  const save = (change: OpenInChange, onRefused?: () => void): void => {
    void saveOpenIn.mutateAsync(change).catch((error: unknown) => {
      onRefused?.();
      notifySaveRefused(error);
    });
  };

  const remove = (items: OpenInItem[], id: string): void => {
    const at = items.findIndex((item) => item.id === id);
    const command = items[at];
    if (command?.kind !== "command") {
      return;
    }
    const drop = notifyUndoable("CUSTOM_COMMAND.REMOVED", {
      detail: command.name,
      onUndo: () => {
        setRestored({ id });
        save({ kind: "restore", command, at });
      },
    });
    save({ kind: "remove", id }, drop);
  };

  if (openIn.data === undefined) {
    return null;
  }

  return (
    <Page>
      <OpenInList
        items={openIn.data.items}
        detected={openIn.data.detected}
        platform={hostPlatform}
        form={form}
        onReorder={(order) => {
          save({
            kind: "reorder",
            order: order.map((item) => item.id),
          });
        }}
        onToggleHidden={(id) => {
          save({ kind: "toggle-hidden", id });
        }}
        restored={restored}
        onRemove={(id) => {
          remove(openIn.data?.items ?? [], id);
        }}
        onOpenForm={setForm}
        onCloseForm={() => {
          setForm(null);
        }}
        onSubmitForm={(draft) => {
          save(
            form?.kind === "edit"
              ? {
                  kind: "edit",
                  command: { id: form.id, kind: "command", ...draft },
                }
              : {
                  kind: "add",
                  command: {
                    id: crypto.randomUUID(),
                    kind: "command",
                    ...draft,
                  },
                },
          );
          setForm(null);
        }}
      />
    </Page>
  );
}
