import { RotateCcw } from "lucide-react";

import { Button } from "~/components/ui/button";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "~/components/ui/tooltip";
import { UploadingSpinner } from "~/components/uploading-spinner";

export type RestoredKind = "task" | "checkout" | "conversation" | "session";

type RestoreButtonProps = {
  kind: RestoredKind;
  blockReason: string | null;
  underWay: boolean;
  onRestore: () => void;
};

const RESTORE_HINTS: Record<RestoredKind, string> = {
  task: "Recreate the worktree, run launch and resume",
  checkout: "Go back to your checkout and resume",
  conversation: "Put it back in the menu and open it",
  session: "Put it back under its task and open it",
};

export function RestoreButton({
  kind,
  blockReason,
  underWay,
  onRestore,
}: RestoreButtonProps) {
  const blocked = blockReason !== null;
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <Button
          size="xs"
          variant="outline"
          aria-disabled={blocked || underWay || undefined}
          aria-busy={underWay || undefined}
          onClick={() => {
            if (!blocked && !underWay) {
              onRestore();
            }
          }}
        >
          {underWay ? <UploadingSpinner /> : <RotateCcw aria-hidden="true" />}
          Restore
        </Button>
      </TooltipTrigger>
      <TooltipContent>{blockReason ?? RESTORE_HINTS[kind]}</TooltipContent>
    </Tooltip>
  );
}
