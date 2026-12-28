import { Copy } from "lucide-react";

import { Button } from "~/components/ui/button";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "~/components/ui/tooltip";

type CopyInstallCommandProps = {
  agent: string;
  command: string;
  onCopied: () => void;
};

export function CopyInstallCommand({
  agent,
  command,
  onCopied,
}: CopyInstallCommandProps) {
  return (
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
  );
}
