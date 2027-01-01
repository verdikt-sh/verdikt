import type { KeepRulePreview, ScopeSettings } from "@repo/sdk";
import { useState } from "react";

import { ConfirmDialog } from "~/components/confirm-dialog";
import {
  SettingLine,
  SettingSwitch,
} from "~/features/settings/components/setting-line";
import {
  DialogLines,
  DialogSize,
  focusOf,
} from "~/features/settings/components/storage/storage-dialogs";
import type { MoveRuleName } from "~/features/settings/lib/keep-options";
import { sendRuleIn, sendsIn } from "~/features/settings/lib/send-choices";
import {
  type ServerKeepsKind,
  serverKeepsText,
} from "~/features/settings/lib/server-keeps";
import type { StorageView } from "~/features/settings/lib/storage-view";
import {
  bytesOf,
  ITEMS,
  moveReasonText,
} from "~/features/settings/lib/stored-item-words";
import { formatCounted, formatNames, formatStoredBytes } from "~/lib/format";
import { THIS_DEVICE } from "~/lib/secret-place";

const MOVED: Record<MoveRuleName, ServerKeepsKind> = {
  conversations: "conversations",
  "archived-documents": "documents",
};

type MoveDialogProps = {
  name: MoveRuleName;
  view: StorageView;
  preview: KeepRulePreview;
  opener: HTMLElement | null;
  onClose: () => void;
  onConfirm: (sendRestOf: readonly string[]) => void;
};

function concerned({ isDefault, organisations, scope }: StorageView) {
  return organisations.filter(
    (settings) => isDefault || settings.scope === scope,
  );
}

function keepsOf(
  { serverKeeps, isServerKeepsUnread }: ScopeSettings,
  { name, what }: { name: string; what: ServerKeepsKind },
): string {
  if (serverKeeps !== null) {
    return serverKeepsText({ name, what, keeps: serverKeeps });
  }
  return isServerKeepsUnread
    ? `What ${name} keeps cannot be read now. Nothing leaves before it can.`
    : `Reading what ${name} keeps…`;
}

export function MoveDialog({
  name,
  view,
  preview: { count, bytes, stays, hidesSecrets },
  opener,
  onClose,
  onConfirm,
}: MoveDialogProps) {
  const [sendsRest, setSendsRest] = useState(true);
  const what = MOVED[name];
  const following = concerned(view).filter(
    ({ chosenKeep }) => !view.isDefault || !chosenKeep.includes(name),
  );
  const withoutRest =
    name === "conversations"
      ? following.filter(
          (settings) =>
            sendsIn(settings, "conversations") &&
            !sendsIn(settings, "side") &&
            sendRuleIn(settings, "side") === "choice",
        )
      : [];
  const isReading = following.some(
    ({ serverKeeps, isServerKeepsUnread }) =>
      serverKeeps === null && !isServerKeepsUnread,
  );
  const asksRest = withoutRest.length > 0;
  const staying = (stays ?? []).filter(
    ({ reason }) => !(asksRest && sendsRest && reason === "rest-not-sent"),
  );
  const today =
    count === 0
      ? "No archived task is concerned today."
      : `${formatCounted(count, ITEMS)} of archived tasks, ${formatStoredBytes(bytes)}, ${count === 1 ? "is" : "are"} concerned today.`;
  return (
    <ConfirmDialog
      title={`Move ${what} to the server?`}
      description={`${today} Each one is sent, read back and compared, then leaves ${THIS_DEVICE.device} 7 days later. What cannot be sent stays here.`}
      confirmLabel="Move"
      variant="default"
      ready={!isReading}
      focus={focusOf(opener)}
      onClose={onClose}
      onConfirm={() => {
        onConfirm(
          asksRest && sendsRest ? withoutRest.map(({ scope }) => scope) : [],
        );
      }}
    >
      <DialogLines>
        {asksRest ? (
          <SettingSwitch
            title="Send the rest of each conversation too"
            detail={`${formatNames(withoutRest.map(({ scope }) => view.nameOf(scope)))} would otherwise hold only part of them, without subagents and large results. They would stay here.`}
            checked={sendsRest}
            onCheckedChange={setSendsRest}
          />
        ) : null}
        {following.length > 0 ? (
          <SettingLine
            title="After that, the server's rules apply"
            detail={following.map((settings) => (
              <div key={settings.scope}>
                {keepsOf(settings, { name: view.nameOf(settings.scope), what })}
              </div>
            ))}
          />
        ) : null}
        {hidesSecrets ? (
          <SettingLine
            title="Secrets stay hidden in what comes back"
            detail="The server gets them masked, and gives them back masked."
          />
        ) : null}
        {staying.length > 0 ? (
          <SettingLine
            title="Stay here for now"
            detail={`${staying.map(({ reason }) => moveReasonText(reason, name)).join(". ")}.`}
          >
            <DialogSize bytes={bytesOf(staying)} />
          </SettingLine>
        ) : null}
      </DialogLines>
    </ConfirmDialog>
  );
}
