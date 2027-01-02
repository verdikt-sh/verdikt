import type { Occurrence } from "@repo/sdk";

import { runName, whoOf } from "~/features/automations/lib/trigger-words";
import { useNow } from "~/hooks/use-now";
import { momentWords } from "~/lib/moment";

export function EventCell({ run }: { run: Occurrence }) {
  const now = useNow();
  const { event } = run;
  const name = runName(run);
  const who = event === null ? null : whoOf(event);
  return (
    <span className="flex min-w-0 flex-1 flex-col py-1.5 @2xl:flex-row @2xl:items-baseline @2xl:gap-3">
      <span className="min-w-0 truncate" title={name}>
        {name}
      </span>{" "}
      <span className="flex min-w-0 gap-2 text-note-muted @2xl:shrink-0">
        {who !== null && <span className="max-w-40 truncate">{who}</span>}{" "}
        <span className="shrink-0 tabular-nums">
          {momentWords(new Date(event?.at ?? run.namedAt), now)}
        </span>
      </span>
    </span>
  );
}
