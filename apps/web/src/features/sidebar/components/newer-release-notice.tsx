import type { PublishedRelease } from "@repo/sdk";
import { CircleArrowUp } from "lucide-react";
import { useEffect } from "react";

import { Button } from "~/components/ui/button";
import { Card } from "~/components/ui/card";
import { useUpdateReady } from "~/hooks/use-update-ready";
import { installUpdate, requestUpdate } from "~/lib/host";
import { messageOf } from "~/lib/messages";
import { openOutside } from "~/lib/open-outside";

export function NewerReleaseNotice({ release }: { release: PublishedRelease }) {
  const downloaded = useUpdateReady() === release.version;
  useEffect(() => {
    requestUpdate(release.version);
  }, [release.version]);
  const { text, action } = messageOf(
    downloaded ? "RELEASE.DOWNLOADED" : "RELEASE.NEWER",
    { version: release.version },
  );
  return (
    <Card tone="info" size="list" className="mx-2 mt-auto mb-2 shrink-0">
      <div className="flex items-start gap-2 px-2.5 py-2">
        <CircleArrowUp
          aria-hidden="true"
          className="mt-px size-3.5 shrink-0 text-info"
        />
        <div className="min-w-0 text-row">
          <div className="font-medium">{text}</div>
          <Button
            variant="inline-link"
            size="inline"
            onClick={() => {
              if (downloaded) {
                installUpdate();
              } else {
                openOutside(release.url);
              }
            }}
          >
            {action}
          </Button>
        </div>
      </div>
    </Card>
  );
}
