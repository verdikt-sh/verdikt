import { useState } from "react";

import { AppUpdateDialog } from "~/components/app-update-dialog";
import { Button } from "~/components/ui/button";
import { SettingLine } from "~/features/settings/components/setting-line";
import type { UpdateState } from "~/features/settings/hooks/use-update-state";
import { GENERAL_SETTINGS } from "~/features/settings/lib/general-settings";
import { hasBreakingNews } from "~/lib/breaking-news";
import { type Message, messageOf } from "~/lib/messages";
import { openOutside } from "~/lib/open-outside";

export const RELEASES_URL = "https://github.com/verdikt-sh/verdikt/releases";

type UpdatesRowProps = {
  update: UpdateState;
  onCheckNow: () => void;
  onInstall: () => void;
  onMove: () => void;
};

function updateMessage(update: UpdateState): Message {
  switch (update.status) {
    case "ready": {
      return messageOf("RELEASE.DOWNLOADED", { version: update.version });
    }
    case "outside-applications": {
      return messageOf("RELEASE.OUTSIDE_APPLICATIONS", {
        version: update.version,
      });
    }
    case "downloading": {
      return messageOf("RELEASE.DOWNLOADING", { version: update.version });
    }
    case "newer": {
      return messageOf("RELEASE.NEWER", { version: update.version });
    }
    case "checking": {
      return messageOf("RELEASE.CHECKING");
    }
    case "current": {
      return messageOf("RELEASE.CURRENT");
    }
    case "unread":
    case "failed": {
      return messageOf("RELEASE.UNREAD");
    }
    case "unchecked": {
      return messageOf("RELEASE.UNCHECKED");
    }
    case "idle": {
      return messageOf("RELEASE.DAILY");
    }
  }
}

function UpdateAction({
  update,
  onInstall,
  onMove,
}: Pick<UpdatesRowProps, "update" | "onInstall" | "onMove">) {
  const { action } = updateMessage(update);
  const [opener, setOpener] = useState<HTMLElement | null>(null);
  if (update.status === "ready") {
    return (
      <>
        <Button
          size="sm"
          onClick={(event) => {
            if (hasBreakingNews(update.breaking)) {
              setOpener(event.currentTarget);
            } else {
              onInstall();
            }
          }}
        >
          {action}
        </Button>
        {opener !== null && (
          <AppUpdateDialog
            release={update}
            focus={{ opener, moveOn: () => undefined }}
            onClose={() => {
              setOpener(null);
            }}
            onInstall={onInstall}
          />
        )}
      </>
    );
  }
  if (update.status === "outside-applications") {
    return (
      <Button size="sm" onClick={onMove}>
        {action}
      </Button>
    );
  }
  return null;
}

export function UpdatesRow({
  update,
  onCheckNow,
  onInstall,
  onMove,
}: UpdatesRowProps) {
  const { text } = updateMessage(update);
  const notes = "url" in update ? update.url : RELEASES_URL;
  return (
    <SettingLine setting={GENERAL_SETTINGS.updates} detail={text}>
      <UpdateAction update={update} onInstall={onInstall} onMove={onMove} />
      <Button
        size="sm"
        variant="outline"
        disabled={update.status === "checking"}
        onClick={onCheckNow}
      >
        Check now
      </Button>
      <Button
        size="sm"
        variant="ghost"
        onClick={() => {
          openOutside(notes);
        }}
      >
        Release notes
      </Button>
    </SettingLine>
  );
}
