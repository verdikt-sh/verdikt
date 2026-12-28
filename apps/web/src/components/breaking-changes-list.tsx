import type { BreakingChanges } from "@repo/sdk";

import { Card } from "~/components/ui/card";
import { MESSAGES } from "~/lib/messages";

export function BreakingChangesList({ changes, isComplete }: BreakingChanges) {
  return (
    <div className="flex flex-col gap-2 text-body">
      {changes.length > 0 && (
        <Card tone="warning" size="snippet" className="shrink-0">
          <div
            role="region"
            aria-label="Breaking changes"
            tabIndex={0}
            className="max-h-52 overflow-y-auto px-3 py-2.5 text-body outline-none"
          >
            <div className="font-medium">Breaking changes</div>
            <ul className="mt-1.5 flex flex-col gap-2">
              {changes.map(({ version, text }, index) => (
                <li key={index} className="flex items-start gap-2.5">
                  <span className="shrink-0 text-muted-foreground tabular-nums">
                    {version}
                  </span>
                  <span className="min-w-0 wrap-anywhere whitespace-pre-wrap">
                    {text}
                  </span>
                </li>
              ))}
            </ul>
          </div>
        </Card>
      )}
      {!isComplete && <p>{MESSAGES["RELEASE.NOTES_UNREAD"].text}</p>}
    </div>
  );
}
