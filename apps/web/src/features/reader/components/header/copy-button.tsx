import { Check } from "lucide-react";

import { Button } from "~/components/ui/button";
import { Tooltip, TooltipTrigger } from "~/components/ui/tooltip";
import { CopyTooltip } from "~/features/reader/components/header/copy-tooltip";
import type { CopyControl } from "~/features/reader/hooks/use-reader-copy";
import { hostPlatform } from "~/lib/host";

type CopyButtonProps = {
  control: CopyControl;
  platform?: string | null;
};

export function CopyButton({
  control: { choice, copied, copy },
  platform = hostPlatform,
}: CopyButtonProps) {
  const Icon = copied ? Check : choice.icon;
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <Button
          variant="ghost-muted"
          size="icon-sm"
          aria-label={choice.label}
          aria-disabled={choice.disabledReason === null ? undefined : true}
          onClick={copy}
        >
          <Icon aria-hidden="true" />
        </Button>
      </TooltipTrigger>
      <CopyTooltip choice={choice} copied={copied} platform={platform} />
    </Tooltip>
  );
}
