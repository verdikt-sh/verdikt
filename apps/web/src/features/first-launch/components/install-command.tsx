import { Copy } from "lucide-react";

import { Button } from "~/components/ui/button";
import { Card } from "~/components/ui/card";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "~/components/ui/tooltip";

type InstallCommandProps = {
  agent: string;
  command: string;
  onCopied: () => void;
};

export function InstallCommand({
  agent,
  command,
  onCopied,
}: InstallCommandProps) {
  return (
    <Card tone="code" size="snippet">
      <div className="flex items-center gap-2 py-1.5 pr-1.5 pl-3">
        <code className="min-w-0 flex-1 truncate font-mono text-command text-code-foreground">
          {command}
        </code>
        <Tooltip>
          <TooltipTrigger asChild>
            <Button
              size="icon-xs"
              variant="ghost"
              aria-label={`Copy the install command of ${agent}`}
              onClick={() => {
                navigator.clipboard
                  .writeText(command)
                  .then(onCopied, () => undefined);
              }}
            >
              <Copy aria-hidden="true" />
            </Button>
          </TooltipTrigger>
          <TooltipContent>Copy</TooltipContent>
        </Tooltip>
      </div>
    </Card>
  );
}
