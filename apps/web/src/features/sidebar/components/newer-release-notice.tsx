import type { PublishedRelease } from "@repo/sdk";
import { CircleArrowUp } from "lucide-react";
import { useEffect } from "react";

import { Button } from "~/components/ui/button";
import { Card } from "~/components/ui/card";
import { useUpdateBlocked } from "~/hooks/use-update-blocked";
import { useUpdateReady } from "~/hooks/use-update-ready";
import { installUpdate, moveToApplications, requestUpdate } from "~/lib/host";
import { type Message, messageOf } from "~/lib/messages";
import { openOutside } from "~/lib/open-outside";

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
  useEffect(() => {
    requestUpdate(release.version);
  }, [release.version]);
  const { text, detail, action } = noticeMessage(state, release.version);
  const viewRelease = (): void => {
    openOutside(release.url);
  };
  return (
    <Card tone="info" size="list" className="mx-2 mt-auto mb-2 shrink-0">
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
          <div className="flex flex-wrap gap-x-3">
            <Button
              variant="inline-link"
              size="inline"
              onClick={() => {
                if (state === "downloaded") {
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
    </Card>
  );
}
