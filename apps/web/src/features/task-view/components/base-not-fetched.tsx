import type { Task } from "@repo/sdk";
import { WifiOff } from "lucide-react";

import { useNow } from "~/hooks/use-now";
import { formatAgo } from "~/lib/date-format";
import { messagePartsOf } from "~/lib/messages";

type BaseNotFetchedProps = {
  base: Task["worktree"]["base"];
};

const CODE = new Set(["remote", "ref"]);

export function BaseNotFetched({ base }: BaseNotFetchedProps) {
  const now = useNow();
  const failed = base?.fetchFailed ?? null;
  if (base === null || failed === null) return null;
  const { remote, lastFetchedAt } = failed;
  const parts =
    lastFetchedAt === null
      ? messagePartsOf("WORKTREE.BASE_NEVER_FETCHED", { remote, ref: base.ref })
      : messagePartsOf("WORKTREE.BASE_NOT_FETCHED", {
          remote,
          ref: base.ref,
          age: formatAgo(now.getTime() - Date.parse(lastFetchedAt)),
        });
  return (
    <p
      role="note"
      className="mt-3 flex items-start gap-2 rounded-lg border px-3 py-2 text-row-muted"
    >
      <WifiOff aria-hidden="true" className="mt-0.5 size-3.5 shrink-0" />
      <span>
        {parts.map((part, index) =>
          "text" in part ? (
            part.text
          ) : (
            <span
              key={index}
              className={CODE.has(part.name) ? "font-mono" : undefined}
            >
              {part.value}
            </span>
          ),
        )}
      </span>
    </p>
  );
}
