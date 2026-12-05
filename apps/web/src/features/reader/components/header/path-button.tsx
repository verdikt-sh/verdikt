import { Check, Copy } from "lucide-react";

import { Button } from "~/components/ui/button";
import { Tooltip, TooltipTrigger } from "~/components/ui/tooltip";
import { CopyTooltip } from "~/features/reader/components/header/copy-tooltip";
import type { CopyControl } from "~/features/reader/hooks/use-reader-copy";
import { hostPlatform } from "~/lib/host";

type PathButtonProps = {
  path: string;
  control: CopyControl | null;
  platform?: string | null;
};

function ShownPath({ path }: { path: string }) {
  return (
    <span
      dir="rtl"
      className="min-w-0 truncate font-mono text-code-line font-normal"
    >
      <span dir="ltr">{path}</span>
    </span>
  );
}

export function PathButton({
  path,
  control,
  platform = hostPlatform,
}: PathButtonProps) {
  if (control === null) {
    return (
      <span className="flex min-w-21 shrink" title={path}>
        <ShownPath path={path} />
      </span>
    );
  }
  const { choice, copied, copy } = control;
  const Icon = copied ? Check : Copy;
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <Button
          variant="ghost-muted"
          size="xs"
          aria-label={`${choice.label} ${path}`}
          className="group/path -ml-2 min-w-21 shrink justify-start"
          onClick={copy}
        >
          <ShownPath path={path} />
          <Icon
            aria-hidden="true"
            className={
              copied
                ? undefined
                : "opacity-0 group-hover/path:opacity-100 group-focus-visible/path:opacity-100"
            }
          />
        </Button>
      </TooltipTrigger>
      <CopyTooltip choice={choice} copied={copied} platform={platform} />
    </Tooltip>
  );
}
