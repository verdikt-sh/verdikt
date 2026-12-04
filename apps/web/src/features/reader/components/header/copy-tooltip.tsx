import type { ShortcutId } from "@repo/sdk/electron-bridge";

import { ShortcutHint } from "~/components/shortcut-hint";
import { TooltipContent } from "~/components/ui/tooltip";
import type { CopyChoice } from "~/hooks/use-document-copy";

const COPY_SHORTCUT_OF: Record<CopyChoice["kind"], ShortcutId | null> = {
  contents: "copy-contents",
  path: "copy-path",
  link: null,
};

export function CopyTooltip({
  choice,
  copied,
  platform,
}: {
  choice: CopyChoice;
  copied: boolean;
  platform: string | null;
}) {
  if (copied) return <TooltipContent>Copied</TooltipContent>;
  if (choice.disabledReason !== null) {
    return (
      <TooltipContent className="max-w-72">
        {choice.disabledReason.text}
      </TooltipContent>
    );
  }
  const shortcut = COPY_SHORTCUT_OF[choice.kind];
  return (
    <TooltipContent>
      <span>{choice.label}</span>
      {shortcut === null ? null : (
        <ShortcutHint id={shortcut} platform={platform} />
      )}
    </TooltipContent>
  );
}
