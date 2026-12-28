import type { PublishedRelease } from "@repo/sdk";
import { CircleArrowUp } from "lucide-react";
import { useEffect, useState } from "react";

import { Button } from "~/components/ui/button";
import { useUpdateBlocked } from "~/hooks/use-update-blocked";
import { useUpdateReady } from "~/hooks/use-update-ready";
import { hasBreakingNews } from "~/lib/breaking-news";
import { installUpdate, moveToApplications, requestUpdate } from "~/lib/host";
import { loadedCode, loadedComponent } from "~/lib/loaded-code";
import { type Message, MESSAGES, messageOf } from "~/lib/messages";
import { openOutside } from "~/lib/open-outside";

const AppUpdateDialog = loadedComponent(
  loadedCode(
    () =>
      import("~/components/app-update-dialog").then(
        (module) => module.AppUpdateDialog,
      ),
    "update question",
  ),
);

type NoticeState = "newer" | "downloaded" | "outside-applications";

function noticeMessage(state: NoticeState, version: string): Message {
  if (state === "downloaded") {
    return messageOf("RELEASE.DOWNLOADED", { version });
  }
  if (state === "outside-applications") {
    return messageOf("RELEASE.OUTSIDE_APPLICATIONS", { version });
  }
  return messageOf("RELEASE.NEWER", { version });
}

function useNoticeState(version: string): NoticeState {
  const downloaded = useUpdateReady() === version;
  const blocked = useUpdateBlocked();
  if (downloaded) {
    return "downloaded";
  }
  return blocked === "outside-applications" ? blocked : "newer";
}

export function NewerReleaseNotice({ release }: { release: PublishedRelease }) {
  const state = useNoticeState(release.version);
  const [opener, setOpener] = useState<HTMLElement | null>(null);
  useEffect(() => {
    requestUpdate(release.version);
  }, [release.version]);
  const asksFirst = hasBreakingNews(release.breaking);
  const { text, detail, action } = noticeMessage(state, release.version);
  const viewRelease = (): void => {
    openOutside(release.url);
  };
  return (
    <>
      <div className="flex items-start gap-2 px-2.5 py-2">
        <CircleArrowUp
          aria-hidden="true"
          className="mt-px size-3.5 shrink-0 text-info"
        />
        <div className="min-w-0 text-row">
          <div className="font-medium">{text}</div>
          {detail === undefined ? null : (
            <div className="text-muted-foreground">{detail}</div>
          )}
          {release.breaking.changes.length > 0 && (
            <div className="text-muted-foreground">
              {MESSAGES["RELEASE.BREAKS"].text}
            </div>
          )}
          <div className="flex flex-wrap gap-x-3">
            <Button
              variant="inline-link"
              size="inline"
              onClick={(event) => {
                if (state === "downloaded" && asksFirst) {
                  setOpener(event.currentTarget);
                } else if (state === "downloaded") {
                  installUpdate();
                } else if (state === "outside-applications") {
                  moveToApplications();
                } else {
                  viewRelease();
                }
              }}
            >
              {action}
            </Button>
            {state === "outside-applications" ? (
              <Button variant="inline-link" size="inline" onClick={viewRelease}>
                {messageOf("RELEASE.NEWER").action}
              </Button>
            ) : null}
          </div>
        </div>
      </div>
      {opener !== null && (
        <AppUpdateDialog
          release={release}
          focus={{ opener, moveOn: () => undefined }}
          onClose={() => {
            setOpener(null);
          }}
          onInstall={installUpdate}
        />
      )}
    </>
  );
}
