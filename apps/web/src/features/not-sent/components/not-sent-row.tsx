import type { ServerConnection, UnsentItem } from "@repo/sdk";

import { opensSomewhere, UnsentLink } from "~/components/app-shell/unsent-link";
import { UnsentMainButton } from "~/components/retry-button";
import { Button } from "~/components/ui/button";
import { UnsentCopyButton } from "~/components/unsent-copy-button";
import { UnsentKindIcon } from "~/components/unsent-kind-icon";
import {
  nextTryWords,
  sinceWords,
} from "~/features/not-sent/lib/not-sent-times";
import { useShowSpace } from "~/hooks/use-current-organisation";
import { useNow } from "~/hooks/use-now";
import { useShownUnreachable } from "~/hooks/use-shown-unreachable";
import { useUnsentActions } from "~/hooks/use-unsent-actions";
import {
  repliesInside,
  unsentExcerpt,
  unsentHeadingInTask,
} from "~/lib/unsent-item";
import { UNSENT_TEXTS } from "~/lib/unsent-messages";

type NotSentRowProps = { item: UnsentItem; connection: ServerConnection };

export function NotSentRow({ item, connection }: NotSentRowProps) {
  const { reason, triedAgain, main, copy } = useUnsentActions(item, connection);
  const offline = useShownUnreachable(connection.link);
  const showSpace = useShowSpace();
  const showItsSpace = (): void => {
    showSpace(connection.orgId);
  };
  const now = useNow();
  const heading = unsentHeadingInTask(item);
  const excerpt = unsentExcerpt(item);
  const about = [
    item.kind === "automation" && !item.deleted ? "Automation" : null,
    repliesInside(item),
    sinceWords(item.since, now),
  ]
    .filter((part) => part !== null)
    .join(" · ");
  return (
    <li
      aria-label={excerpt === null ? heading : `${heading}: ${excerpt}`}
      className="flex flex-wrap items-start justify-end gap-x-4 gap-y-3 border-b px-4 py-3"
    >
      <div className="flex min-w-0 flex-1 basis-64 gap-2.5">
        <span className="flex h-4.5 items-center">
          <UnsentKindIcon kind={item.kind} />
        </span>
        <div className="min-w-0">
          <div className="flex min-w-0 flex-wrap items-baseline gap-x-2">
            <span className="min-w-0 truncate text-item-title">
              {opensSomewhere(item) ? (
                <UnsentLink
                  item={item}
                  className="rounded-sm outline-none hover:underline focus-visible:ring-2 focus-visible:ring-ring/60 focus-visible:ring-inset"
                  onClick={showItsSpace}
                >
                  {heading}
                </UnsentLink>
              ) : (
                heading
              )}
            </span>
            <span className="text-item-detail-muted">{about}</span>
          </div>
          {excerpt !== null && (
            <p className="mt-0.5 line-clamp-2 text-row wrap-anywhere">
              “{excerpt}”
            </p>
          )}
          <p className="mt-0.5 text-item-detail-muted">
            {reason}{" "}
            {item.nextAttemptAt !== null &&
              !offline &&
              `${nextTryWords(item.nextAttemptAt, now)} `}
            <span role="status">
              {triedAgain ? UNSENT_TEXTS.triedAgain : null}
            </span>
          </p>
        </div>
      </div>
      <div className="-mt-1 flex shrink-0 items-center gap-1.5">
        {copy !== null && <UnsentCopyButton copy={copy} />}
        {item.kind === "document" && opensSomewhere(item) && (
          <Button asChild variant="ghost" size="sm">
            <UnsentLink
              item={item}
              aria-label={`Open ${heading}`}
              onClick={showItsSpace}
            >
              Open
            </UnsentLink>
          </Button>
        )}
        <UnsentMainButton action={main} />
      </div>
    </li>
  );
}
