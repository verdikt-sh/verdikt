import type { WorktreeFailure } from "@repo/sdk";
import { RotateCw } from "lucide-react";

import { Button } from "~/components/ui/button";
import { MESSAGES } from "~/lib/messages";
import { worktreeFailureMessage } from "~/lib/worktree-failure";

type WorktreeFailedProps = {
  failure: WorktreeFailure | null;
  retrying: boolean;
  onRetry: (() => void) | null;
};

export function WorktreeFailed({
  failure,
  retrying,
  onRetry,
}: WorktreeFailedProps) {
  if (retrying) {
    return MESSAGES["WORKTREE.CREATING"].text;
  }
  return (
    <>
      <span role="alert">{MESSAGES[worktreeFailureMessage(failure)].text}</span>
      {onRetry !== null && (
        <Button size="sm" variant="outline" className="ml-3" onClick={onRetry}>
          <RotateCw aria-hidden="true" data-icon="inline-start" />
          Try again
        </Button>
      )}
    </>
  );
}
