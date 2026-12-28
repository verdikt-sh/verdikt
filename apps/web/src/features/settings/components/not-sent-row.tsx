import type { UnsentItem } from "@repo/sdk";

import { opensSomewhere, UnsentLink } from "~/components/app-shell/unsent-link";
import { UnsentMainButton } from "~/components/retry-button";
import { Button } from "~/components/ui/button";
import { UnsentCopyButton } from "~/components/unsent-copy-button";
import { UnsentKindIcon } from "~/components/unsent-kind-icon";
import { useUnsentActions } from "~/hooks/use-unsent-actions";
import { cn } from "~/lib/cn";
import {
  repliesInside,
  unsentExcerpt,
  unsentHeading,
  unsentPlace,
} from "~/lib/unsent-item";
import { UNSENT_TEXTS } from "~/lib/unsent-messages";

export function NotSentRow({ item }: { item: UnsentItem }) {
  const { reason, triedAgain, main, copy } = useUnsentActions(item);
  const heading = unsentHeading(item);
  const excerpt = unsentExcerpt(item);
  const place = [repliesInside(item), unsentPlace(item)]
    .filter((part) => part !== null)
    .join(" · ");
  return (
    <li
      aria-label={excerpt === null ? heading : `${heading}: ${excerpt}`}
      className="flex flex-wrap items-start justify-end gap-x-4 gap-y-3 px-4 py-3"
    >
      <div className="flex min-w-0 flex-1 basis-64 gap-2.5">
        <span className="flex h-4.5 items-center">
          <UnsentKindIcon kind={item.kind} />
        </span>
        <div className="min-w-0">
          <div className="flex min-w-0 items-baseline gap-2">
            <span
              className={cn(
                "min-w-0 truncate text-item-title",
                place !== "" && "max-w-2/3 shrink-0",
              )}
            >
              {opensSomewhere(item) ? (
                <UnsentLink
                  item={item}
                  className="rounded-sm outline-none hover:underline focus-visible:ring-2 focus-visible:ring-ring/60"
                >
                  {heading}
                </UnsentLink>
              ) : (
                heading
              )}
            </span>
            {place !== "" && (
              <span className="min-w-0 flex-1 truncate text-item-detail-muted">
                {place}
              </span>
            )}
          </div>
          {excerpt !== null && (
            <p className="mt-0.5 line-clamp-2 text-row wrap-anywhere">
              “{excerpt}”
            </p>
          )}
          <p className="mt-0.5 text-item-detail-muted">
            {reason}{" "}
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
            <UnsentLink item={item} aria-label={`Open ${heading}`}>
              Open
            </UnsentLink>
          </Button>
        )}
        <UnsentMainButton action={main} />
      </div>
    </li>
  );
}
