import { Unplug } from "lucide-react";

import { Empty } from "~/components/ui/empty";
import { Stage } from "~/components/ui/stage";
import { messageOf } from "~/lib/messages";
import type { SharingPause } from "~/lib/sharing-pause";

type SharingPausedProps = {
  title: string;
  pause: SharingPause;
  place?: "section" | "page";
  about?: "own" | "member";
};

const CODES = {
  own: {
    app: "SHARING.NEEDS_SERVER_APP",
    server: "SHARING.NEEDS_SERVER_SERVER",
  },
  member: {
    app: "SHARING.NEEDS_SERVER_MEMBER_APP",
    server: "SHARING.NEEDS_SERVER_MEMBER_SERVER",
  },
} as const;

export function SharingPaused({
  title,
  pause,
  place = "section",
  about = "own",
}: SharingPausedProps) {
  const message = messageOf(CODES[about][pause.outdated], {
    organisation: pause.organisation,
  });
  const empty = (
    <Empty
      icon={<Unplug aria-hidden="true" className="size-4.5" />}
      title={title}
      frame={place === "page" ? "none" : "dashed"}
    >
      {message.text} {message.detail}
    </Empty>
  );
  return place === "page" ? (
    <Stage>
      <div className="px-8">{empty}</div>
    </Stage>
  ) : (
    <div className="mt-8">{empty}</div>
  );
}
