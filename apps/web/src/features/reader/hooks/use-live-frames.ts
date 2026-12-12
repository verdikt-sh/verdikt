import { useState } from "react";

import { liveFrames } from "~/features/reader/lib/html/live-frames";

export function useLiveFrames(panel: {
  tabs: readonly string[];
  doc: string | null;
}): readonly string[] {
  const [recent, setRecent] = useState<readonly string[]>([]);
  const live = liveFrames(recent, panel);
  if (live.join("\n") !== recent.join("\n")) setRecent(live);
  return live;
}
