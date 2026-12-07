import { Copy, GitBranch } from "lucide-react";

import { Button } from "~/components/ui/button";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "~/components/ui/tooltip";

type BranchLineProps = { branch: string; onCopy: (branch: string) => void };

export function BranchLine({ branch, onCopy }: BranchLineProps) {
  return (
    <div className="flex min-w-0 flex-1 items-center gap-1.5 text-row">
      <GitBranch
        role="img"
        aria-label="Branch"
        className="size-3.5 shrink-0 text-muted-foreground"
      />
      <span className="truncate font-mono text-code-line" title={branch}>
        {branch}
      </span>
      <Tooltip>
        <TooltipTrigger asChild>
          <Button
            variant="ghost-muted"
            size="icon-xs"
            aria-label="Copy branch name"
            className="app-no-drag shrink-0"
            onClick={() => {
              onCopy(branch);
            }}
          >
            <Copy aria-hidden="true" />
          </Button>
        </TooltipTrigger>
        <TooltipContent>Copy branch name</TooltipContent>
      </Tooltip>
    </div>
  );
}
